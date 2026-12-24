import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from '../src/services/reelsDatabaseService.ts';
import { invalidateBrainCache } from './creatorBrain.ts';
import type {
  GoldenExemplar,
  GoldenExemplarBeatExcerpt,
  GoldenExemplarSource,
  ScriptLearningContext,
  ScriptPlaybookResponse,
  ScriptPlaybookRule,
  ScriptPlaybookRuleScope,
  ScriptPlaybookRuleSource,
  ScriptQualityAuditSnapshot,
} from '../src/types/scriptPlaybook.ts';

export const SCRIPT_RULE_CATEGORY = 'script_rule' as const;
export const GOLDEN_EXEMPLAR_CATEGORY = 'golden_exemplar' as const;
export const PLAYBOOK_FACT_KEY_PREFIX = 'sp_' as const;
export const PLAYBOOK_RULE_KEY_PREFIX = 'sp_rule_' as const;
export const PLAYBOOK_EXEMPLAR_KEY_PREFIX = 'sp_exemplar_' as const;

export const MAX_ACTIVE_RULES_PER_PROFILE = 30;
export const MAX_GOLDEN_EXEMPLARS_PER_PROFILE = 12;
export const MAX_RETRIEVED_RULES = 6;
export const MAX_RETRIEVED_EXEMPLARS = 2;
export const MAX_EXEMPLAR_CONTEXT_TOKENS = 450;
export const DEDUP_KEYWORD_OVERLAP_THRESHOLD = 0.65;
export const MIN_PRUNE_RETRIEVALS = 3;
export const PRUNE_UTILITY_THRESHOLD = 0.25;

export interface PlaybookSupabaseRow {
  id: string;
  user_id: string;
  profile_id: string;
  category: string;
  fact_key: string;
  fact_text: string;
  confidence: number;
  source_thread_id?: string | null;
  expires_at?: string | null;
  dismissed_at?: string | null;
  created_at: string;
  updated_at: string;
}

interface StoredRuleEnvelope {
  v: 1;
  kind: 'rule';
  ruleText: string;
  antiPattern: string;
  scope: ScriptPlaybookRuleScope;
  structureArchetype: string;
  source: ScriptPlaybookRuleSource;
  confidence: number;
  utilityScore: number;
  evidenceCount: number;
  timesRetrieved: number;
  keptCount: number;
  rewrittenCount: number;
  pinned: boolean;
}

interface StoredExemplarEnvelope {
  v: 1;
  kind: 'exemplar';
  scriptId: string;
  title: string;
  structureArchetype: string;
  format: string;
  idealLength: string;
  source: GoldenExemplarSource;
  beatCadence: GoldenExemplarBeatExcerpt[];
  whyItWorked: string;
  utilityScore: number;
  pinned: boolean;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'you', 'are',
  'not', 'but', 'have', 'has', 'was', 'were', 'will', 'can', 'use', 'using', 'when',
  'where', 'what', 'why', 'how', 'all', 'any', 'more', 'most', 'less', 'very', 'just',
  'like', 'than', 'then', 'them', 'they', 'their', 'about', 'after', 'before', 'make',
  'keep', 'over', 'under', 'only', 'also', 'always', 'never', 'avoid', 'start', 'open',
  'script', 'scripts', 'beat', 'beats', 'video', 'videos', 'line', 'lines',
]);

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clampUtility(n: number): number {
  if (!Number.isFinite(n)) return 0.65;
  return round3(Math.max(0.05, Math.min(1.0, n)));
}

function clampConfidence(n: number): number {
  if (!Number.isFinite(n)) return 0.68;
  return round3(Math.max(0.1, Math.min(1.0, n)));
}

function resolveDb(supabase?: SupabaseClient | null): SupabaseClient | null {
  return supabase ?? getSupabaseAdminClient();
}

export function normalizeStructureArchetype(raw: unknown, fallback = 'general_short_form'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  if (!cleaned) return fallback;
  return cleaned;
}

export function inferStructureArchetype(input: {
  structureArchetype?: string | null;
  archetype?: string | null;
  category?: string | null;
  format?: string | null;
  productionFormat?: string | null;
  title?: string | null;
  topic?: string | null;
  templateId?: string | null;
}): string {
  const explicit = normalizeStructureArchetype(input.structureArchetype || input.archetype, '');
  if (explicit && explicit !== 'all') return explicit;

  const combined = `${input.templateId || ''} ${input.category || ''} ${input.title || ''} ${input.topic || ''}`
    .toLowerCase()
    .trim();

  if (
    /(?<![\p{L}\p{N}])(?:experiment|tested|i\s+tried|challenge|verdict|days?\s+of|hours?\s+of|getestet|am\s+testat|probé|j'ai\s+testé|ho\s+testato|testei|эксперимент|челлендж|протестировал\p{L}*|\d+\s+(?:дн\p{L}*|tage|zile|días|jours|giorni|dias))(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'experiment_verdict';
  }
  if (
    /(?<![\p{L}\p{N}])(?:myth|lie|wrong|stop\s+doing|contrarian|unpopular|mistake|truth\s+about|mythos|fehler|hör\s+auf|greșeală|mit|error|mito|deja\s+de|erreur|mythe|errore|erro|ошибк\p{L}*|миф|ложь|правда\s+о|перестань\s+делать)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'contrarian_myth_bust';
  }
  if (
    /(?<![\p{L}\p{N}])(?:breakdown|case\s+study|teardown|how\s+.*\s+went\s+viral|deconstruct|analyzed|fallstudie|analyse|studiu\s+de\s+caz|analiză|desglose|caso\s+de\s+estudio|étude\s+de\s+cas|caso\s+studio|estudo\s+de\s+caso|разбор|кейс|почему\s+.*\s+вирусн\p{L}*)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'case_study_breakdown';
  }
  if (
    /(?<![\p{L}\p{N}])(?:step\s+by\s+step|tutorial|how\s+to|framework|playbook|blueprint|guide|checklist|anleitung|schritt\s+für\s+schritt|ghid|pas\s+cu\s+pas|paso\s+a\s+paso|tutoriel|guida|passo\s+a\s+passo|пошагов\p{L}*|туториал|гайд|чек[- ]?лист|как\s+сделать)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'step_by_step_tutorial';
  }
  if (
    /(?<![\p{L}\p{N}])(?:story|storytime|journey|behind\s+the\s+scenes|bts|day\s+in\s+the\s+life|confession|geschichte|poveste|historia|histoire|storia|história|истори\p{L}*|закулисье|признани\p{L}*)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'story_arc';
  }
  if (
    /(?<![\p{L}\p{N}])(?:vs\.?|versus|compare|comparison|cheap\s+vs|before\s+and\s+after|before\/after|vergleich|vorher[\s-]?nachher|comparație|comparación|comparaison|confronto|comparação|сравнени\p{L}*|против|до\s+и\s+после)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'comparison_versus';
  }
  if (
    /(?<![\p{L}\p{N}])(?:top\s+\d+|\d+\s+(?:ways|tips|tools|rules|tipps|regeln|wege|sfaturi|reguli|consejos|reglas|conseils|règles|consigli|regole|dicas|regras|совет\p{L}*|способ\p{L}*|правил\p{L}*|инструмент\p{L}*)|listicle|ranked|топ[- ]?\d+)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'rapid_listicle';
  }

  const fmt = normalizeStructureArchetype(input.productionFormat || input.format, '');
  if (fmt === 'cinematic_visual') return 'cinematic_visual_story';
  if (fmt === 'voiceover_broll') return 'voiceover_essay';
  if (fmt === 'text_over_broll') return 'visual_hook_text_card';
  return 'general_short_form';
}

export function estimateTokens(text: string): number {
  const clean = (text || '').trim();
  if (!clean) return 0;
  return Math.ceil(clean.length / 4);
}

export function truncateWords(raw: string, maxWords: number): string {
  const words = (raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return `${words.slice(0, maxWords).join(' ')}…`;
}

export function extractBeatCadenceExcerpts(
  beats: Array<{
    section?: string;
    label?: string;
    spokenScript?: string;
    voiceover?: string;
    onScreenText?: string;
    visualCue?: string;
  }>
): GoldenExemplarBeatExcerpt[] {
  return (beats || []).slice(0, 10).map((b, idx) => {
    const label = String(b.section || b.label || `Beat ${idx + 1}`).trim().slice(0, 48);
    const primaryText = String(
      b.spokenScript || b.voiceover || b.onScreenText || b.visualCue || ''
    ).trim();
    return {
      index: idx,
      label,
      excerpt: truncateWords(primaryText, 24),
    };
  });
}

export function hasVerifiedOutcomeMetrics(
  metrics:
    | {
        views?: number;
        likes?: number;
        comments?: number;
        saves?: number;
        shares?: number;
        followersGained?: number;
      }
    | null
    | undefined
): boolean {
  if (!metrics) return false;
  const pos = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return (
    pos(metrics.views) > 0 ||
    pos(metrics.likes) > 0 ||
    pos(metrics.comments) > 0 ||
    pos(metrics.saves) > 0 ||
    pos(metrics.shares) > 0 ||
    pos(metrics.followersGained) > 0
  );
}

export function extractNormalizedKeywords(text: string): Set<string> {
  const rawTokens = (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 3 && !STOPWORDS.has(tok));
  return new Set(rawTokens);
}

export function computeKeywordOverlapRatio(textA: string, textB: string): number {
  const setA = extractNormalizedKeywords(textA);
  const setB = extractNormalizedKeywords(textB);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection += 1;
  }
  const minSize = Math.min(setA.size, setB.size);
  return round3(intersection / Math.max(1, minSize));
}

function buildRuleFactKey(scope: ScriptPlaybookRuleScope, archetype: string, ruleText: string): string {
  const hash = createHash('sha256')
    .update(`${scope}|${archetype}|${ruleText.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 16);
  return `${PLAYBOOK_RULE_KEY_PREFIX}${hash}`;
}

function buildExemplarFactKey(scriptId: string): string {
  const slug = String(scriptId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .slice(0, 64);
  if (slug) return `${PLAYBOOK_EXEMPLAR_KEY_PREFIX}${slug}`;
  return `${PLAYBOOK_EXEMPLAR_KEY_PREFIX}${randomUUID().slice(0, 12)}`;
}

export function parsePlaybookRuleRow(row: PlaybookSupabaseRow): ScriptPlaybookRule | null {
  if (!row || row.category !== SCRIPT_RULE_CATEGORY || row.dismissed_at) return null;
  try {
    const parsed = JSON.parse(row.fact_text) as Partial<StoredRuleEnvelope>;
    if (parsed.kind !== 'rule' || typeof parsed.ruleText !== 'string' || !parsed.ruleText.trim()) {
      return null;
    }
    const scope: ScriptPlaybookRuleScope =
      parsed.scope === 'structure_beat' ? 'structure_beat' : 'voice_style';
    const source: ScriptPlaybookRuleSource =
      parsed.source === 'quick_rewrite' ||
      parsed.source === 'banger_result' ||
      parsed.source === 'flop_guardrail' ||
      parsed.source === 'manual'
        ? parsed.source
        : 'edit_learned';
    return {
      id: row.id,
      userId: row.user_id,
      profileId: row.profile_id || 'default',
      ruleText: parsed.ruleText.trim(),
      antiPattern: typeof parsed.antiPattern === 'string' ? parsed.antiPattern.trim() : '',
      scope,
      structureArchetype:
        parsed.structureArchetype === 'all'
          ? 'all'
          : normalizeStructureArchetype(parsed.structureArchetype, 'all'),
      source,
      confidence: clampConfidence(
        typeof parsed.confidence === 'number' ? parsed.confidence : Number(row.confidence || 0.68)
      ),
      utilityScore: clampUtility(
        typeof parsed.utilityScore === 'number'
          ? parsed.utilityScore
          : Number(row.confidence || 0.68)
      ),
      evidenceCount: Math.max(1, Math.round(Number(parsed.evidenceCount || 1))),
      timesRetrieved: Math.max(0, Math.round(Number(parsed.timesRetrieved || 0))),
      keptCount: Math.max(0, Math.round(Number(parsed.keptCount || 0))),
      rewrittenCount: Math.max(0, Math.round(Number(parsed.rewrittenCount || 0))),
      pinned: parsed.pinned === true,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

export function parseGoldenExemplarRow(row: PlaybookSupabaseRow): GoldenExemplar | null {
  if (!row || row.category !== GOLDEN_EXEMPLAR_CATEGORY || row.dismissed_at) return null;
  try {
    const parsed = JSON.parse(row.fact_text) as Partial<StoredExemplarEnvelope>;
    if (parsed.kind !== 'exemplar' || typeof parsed.title !== 'string' || !parsed.title.trim()) {
      return null;
    }
    const source: GoldenExemplarSource =
      parsed.source === 'banger_result' ||
      parsed.source === 'filmed_clean' ||
      parsed.source === 'user_pinned'
        ? parsed.source
        : 'user_pinned';
    const beatCadence: GoldenExemplarBeatExcerpt[] = Array.isArray(parsed.beatCadence)
      ? parsed.beatCadence
          .filter((b) => b && typeof b.label === 'string')
          .slice(0, 10)
          .map((b, idx) => ({
            index: typeof b.index === 'number' ? b.index : idx,
            label: String(b.label).trim().slice(0, 48),
            excerpt: truncateWords(String(b.excerpt || ''), 24),
          }))
      : [];
    return {
      id: row.id,
      userId: row.user_id,
      profileId: row.profile_id || 'default',
      scriptId: String(parsed.scriptId || row.fact_key.replace(PLAYBOOK_EXEMPLAR_KEY_PREFIX, '')),
      title: parsed.title.trim().slice(0, 160),
      structureArchetype: normalizeStructureArchetype(
        parsed.structureArchetype,
        'general_short_form'
      ),
      format: normalizeStructureArchetype(parsed.format, 'talking_head'),
      idealLength: String(parsed.idealLength || '35-45s').trim().slice(0, 32),
      source,
      beatCadence,
      whyItWorked: String(parsed.whyItWorked || '').trim().slice(0, 260),
      utilityScore: clampUtility(
        typeof parsed.utilityScore === 'number'
          ? parsed.utilityScore
          : Number(row.confidence || 0.85)
      ),
      pinned: parsed.pinned === true || source === 'user_pinned',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

function serializeRuleEnvelope(rule: Omit<ScriptPlaybookRule, 'id' | 'userId' | 'profileId' | 'createdAt' | 'updatedAt'>): string {
  const payload: StoredRuleEnvelope = {
    v: 1,
    kind: 'rule',
    ruleText: rule.ruleText.trim().slice(0, 280),
    antiPattern: (rule.antiPattern || '').trim().slice(0, 160),
    scope: rule.scope,
    structureArchetype:
      rule.structureArchetype === 'all'
        ? 'all'
        : normalizeStructureArchetype(rule.structureArchetype, 'all'),
    source: rule.source,
    confidence: clampConfidence(rule.confidence),
    utilityScore: clampUtility(rule.utilityScore),
    evidenceCount: Math.max(1, Math.round(rule.evidenceCount)),
    timesRetrieved: Math.max(0, Math.round(rule.timesRetrieved)),
    keptCount: Math.max(0, Math.round(rule.keptCount)),
    rewrittenCount: Math.max(0, Math.round(rule.rewrittenCount)),
    pinned: Boolean(rule.pinned),
  };
  return JSON.stringify(payload);
}

function serializeExemplarEnvelope(
  ex: Omit<GoldenExemplar, 'id' | 'userId' | 'profileId' | 'createdAt' | 'updatedAt'>
): string {
  const payload: StoredExemplarEnvelope = {
    v: 1,
    kind: 'exemplar',
    scriptId: ex.scriptId.trim().slice(0, 80),
    title: ex.title.trim().slice(0, 160),
    structureArchetype: normalizeStructureArchetype(ex.structureArchetype, 'general_short_form'),
    format: normalizeStructureArchetype(ex.format, 'talking_head'),
    idealLength: (ex.idealLength || '35-45s').trim().slice(0, 32),
    source: ex.source,
    beatCadence: (ex.beatCadence || []).slice(0, 10).map((b, idx) => ({
      index: typeof b.index === 'number' ? b.index : idx,
      label: String(b.label || `Beat ${idx + 1}`).trim().slice(0, 48),
      excerpt: truncateWords(String(b.excerpt || ''), 24),
    })),
    whyItWorked: (ex.whyItWorked || '').trim().slice(0, 260),
    utilityScore: clampUtility(ex.utilityScore),
    pinned: Boolean(ex.pinned),
  };
  return JSON.stringify(payload);
}

async function fetchActivePlaybookRows(params: {
  userId: string;
  profileId: string;
  category?: typeof SCRIPT_RULE_CATEGORY | typeof GOLDEN_EXEMPLAR_CATEGORY;
  supabase?: SupabaseClient | null;
}): Promise<PlaybookSupabaseRow[]> {
  const db = resolveDb(params.supabase);
  if (!db || !params.userId) return [];
  const safeProfileId = (params.profileId || 'default').trim() || 'default';

  let query = db
    .from('agent_episodic_memories')
    .select(
      'id, user_id, profile_id, category, fact_key, fact_text, confidence, source_thread_id, expires_at, dismissed_at, created_at, updated_at'
    )
    .eq('user_id', params.userId)
    .eq('profile_id', safeProfileId)
    .is('dismissed_at', null);

  if (params.category) {
    query = query.eq('category', params.category);
  } else {
    query = query.in('category', [SCRIPT_RULE_CATEGORY, GOLDEN_EXEMPLAR_CATEGORY]);
  }

  const { data, error } = await query.order('confidence', { ascending: false }).limit(120);
  if (error || !Array.isArray(data)) return [];
  return data as PlaybookSupabaseRow[];
}

export interface UpsertPlaybookRuleInput {
  userId: string;
  profileId: string;
  ruleText: string;
  antiPattern?: string;
  scope: ScriptPlaybookRuleScope;
  structureArchetype?: string;
  source: ScriptPlaybookRuleSource;
  confidence?: number;
  utilityScore?: number;
  pinned?: boolean;
  supabase?: SupabaseClient | null;
}

export interface UpsertPlaybookRuleResult {
  action: 'inserted' | 'reinforced' | 'skipped';
  rule: ScriptPlaybookRule | null;
  prunedCount: number;
}

/**
 * Inserts a learned rule or reinforces an existing semantically/token-similar rule
 * (>= 0.65 normalized keyword overlap on the same scope & archetype), then enforces
 * the per-profile cap (<= 30 active rules, never evicting pinned entries).
 */
export async function upsertPlaybookRule(
  input: UpsertPlaybookRuleInput
): Promise<UpsertPlaybookRuleResult> {
  const db = resolveDb(input.supabase);
  const cleanText = String(input.ruleText || '').trim().replace(/\s+/g, ' ').slice(0, 280);
  if (!db || !input.userId || cleanText.length < 10) {
    return { action: 'skipped', rule: null, prunedCount: 0 };
  }

  const safeProfileId = (input.profileId || 'default').trim() || 'default';
  const scope: ScriptPlaybookRuleScope =
    input.scope === 'structure_beat' ? 'structure_beat' : 'voice_style';
  const archetype =
    !input.structureArchetype || input.structureArchetype === 'all'
      ? 'all'
      : normalizeStructureArchetype(input.structureArchetype, 'all');
  const antiPattern = String(input.antiPattern || '').trim().slice(0, 160);
  const incomingConfidence = clampConfidence(input.confidence ?? 0.72);
  const incomingUtility = clampUtility(input.utilityScore ?? incomingConfidence);
  const nowIso = new Date().toISOString();

  const existingRows = await fetchActivePlaybookRows({
    userId: input.userId,
    profileId: safeProfileId,
    category: SCRIPT_RULE_CATEGORY,
    supabase: db,
  });

  const existingRules = existingRows
    .map((r) => ({ row: r, rule: parsePlaybookRuleRow(r) }))
    .filter((x): x is { row: PlaybookSupabaseRow; rule: ScriptPlaybookRule } => Boolean(x.rule));

  const incomingCompareText = `${cleanText} ${antiPattern}`.trim();
  let bestMatch: { row: PlaybookSupabaseRow; rule: ScriptPlaybookRule; overlap: number } | null =
    null;

  for (const item of existingRules) {
    if (item.rule.scope !== scope) continue;
    if (item.rule.structureArchetype !== archetype) continue;
    const existingCompareText = `${item.rule.ruleText} ${item.rule.antiPattern}`.trim();
    const overlap = computeKeywordOverlapRatio(incomingCompareText, existingCompareText);
    if (
      overlap >= DEDUP_KEYWORD_OVERLAP_THRESHOLD &&
      (!bestMatch || overlap > bestMatch.overlap)
    ) {
      bestMatch = { ...item, overlap };
    }
  }

  if (bestMatch) {
    const nextUtility = clampUtility(Math.min(1.0, bestMatch.rule.utilityScore + 0.08));
    const nextConfidence = clampConfidence(Math.max(bestMatch.rule.confidence, incomingConfidence));
    const nextEvidence = bestMatch.rule.evidenceCount + 1;
    const nextRule: ScriptPlaybookRule = {
      ...bestMatch.rule,
      antiPattern: bestMatch.rule.antiPattern || antiPattern,
      confidence: nextConfidence,
      utilityScore: nextUtility,
      evidenceCount: nextEvidence,
      pinned: bestMatch.rule.pinned || Boolean(input.pinned),
      updatedAt: nowIso,
    };

    const { error } = await db
      .from('agent_episodic_memories')
      .update({
        fact_text: serializeRuleEnvelope(nextRule),
        confidence: nextUtility,
        updated_at: nowIso,
      })
      .eq('id', bestMatch.rule.id)
      .eq('user_id', input.userId)
      .eq('profile_id', safeProfileId);

    if (error) {
      return { action: 'skipped', rule: null, prunedCount: 0 };
    }
    invalidateBrainCache(input.userId, safeProfileId);
    return { action: 'reinforced', rule: nextRule, prunedCount: 0 };
  }

  const factKey = buildRuleFactKey(scope, archetype, cleanText);
  const newRuleCore = {
    ruleText: cleanText,
    antiPattern,
    scope,
    structureArchetype: archetype,
    source: input.source,
    confidence: incomingConfidence,
    utilityScore: incomingUtility,
    evidenceCount: 1,
    timesRetrieved: 0,
    keptCount: 0,
    rewrittenCount: 0,
    pinned: Boolean(input.pinned),
  };

  const { data: upsertedRows, error } = await db
    .from('agent_episodic_memories')
    .upsert(
      [
        {
          user_id: input.userId,
          profile_id: safeProfileId,
          category: SCRIPT_RULE_CATEGORY,
          fact_key: factKey,
          fact_text: serializeRuleEnvelope(newRuleCore),
          confidence: incomingUtility,
          source_thread_id: null,
          expires_at: null,
          dismissed_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'user_id,profile_id,fact_key' }
    )
    .select(
      'id, user_id, profile_id, category, fact_key, fact_text, confidence, source_thread_id, expires_at, dismissed_at, created_at, updated_at'
    );

  if (error) {
    return { action: 'skipped', rule: null, prunedCount: 0 };
  }

  const insertedRow = Array.isArray(upsertedRows)
    ? (upsertedRows[0] as PlaybookSupabaseRow | undefined)
    : undefined;
  const savedRule = insertedRow
    ? parsePlaybookRuleRow(insertedRow)
    : {
        id: factKey,
        userId: input.userId,
        profileId: safeProfileId,
        ...newRuleCore,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

  const prunedCount = await enforceProfileRuleCap({
    userId: input.userId,
    profileId: safeProfileId,
    supabase: db,
  });

  invalidateBrainCache(input.userId, safeProfileId);
  return { action: 'inserted', rule: savedRule, prunedCount };
}

export async function enforceProfileRuleCap(params: {
  userId: string;
  profileId: string;
  maxRules?: number;
  supabase?: SupabaseClient | null;
}): Promise<number> {
  const db = resolveDb(params.supabase);
  if (!db || !params.userId) return 0;
  const safeProfileId = (params.profileId || 'default').trim() || 'default';
  const maxRules = params.maxRules ?? MAX_ACTIVE_RULES_PER_PROFILE;

  const rows = await fetchActivePlaybookRows({
    userId: params.userId,
    profileId: safeProfileId,
    category: SCRIPT_RULE_CATEGORY,
    supabase: db,
  });
  const rules = rows
    .map(parsePlaybookRuleRow)
    .filter((r): r is ScriptPlaybookRule => Boolean(r));

  if (rules.length <= maxRules) return 0;

  const unpinned = rules
    .filter((r) => !r.pinned)
    .sort((a, b) => {
      if (a.utilityScore !== b.utilityScore) return a.utilityScore - b.utilityScore;
      if (a.evidenceCount !== b.evidenceCount) return a.evidenceCount - b.evidenceCount;
      return a.updatedAt.localeCompare(b.updatedAt);
    });

  const excess = rules.length - maxRules;
  const toEvict = unpinned.slice(0, excess);
  if (toEvict.length === 0) return 0;

  const nowIso = new Date().toISOString();
  let pruned = 0;
  for (const rule of toEvict) {
    const { error } = await db
      .from('agent_episodic_memories')
      .update({ dismissed_at: nowIso, updated_at: nowIso })
      .eq('id', rule.id)
      .eq('user_id', params.userId)
      .eq('profile_id', safeProfileId);
    if (!error) pruned += 1;
  }
  return pruned;
}

export interface GoldenExemplarQualificationInput {
  trigger: GoldenExemplarSource;
  outcome?: 'untested' | 'banger' | 'solid' | 'flop' | string | null;
  metrics?: {
    views?: number;
    likes?: number;
    comments?: number;
    saves?: number;
    shares?: number;
    followersGained?: number;
  } | null;
  productionStage?: string | null;
  overallChurnRatio?: number | null;
  qualityAudit?: ScriptQualityAuditSnapshot | null;
}

export interface GoldenExemplarQualificationResult {
  qualified: boolean;
  source?: GoldenExemplarSource;
  initialUtilityScore?: number;
  pinned?: boolean;
  reason: string;
}

/**
 * STRICT QUALIFICATION GATE (ZERO POLLUTION):
 * A script may become a Golden Exemplar ONLY via:
 * 1) Verified Banger result with real post-publish numeric metrics (> 0)
 * 2) Marked Filmed/Shot/Posted AND overallChurnRatio < 0.25 AND qualityAudit.finalScore >= 85
 * 3) Explicitly pinned by the creator (user_pinned)
 * NEVER auto-promotes Untested / 0-metric unfilmed drafts!
 */
export function evaluateGoldenExemplarQualification(
  input: GoldenExemplarQualificationInput
): GoldenExemplarQualificationResult {
  if (input.trigger === 'user_pinned') {
    return {
      qualified: true,
      source: 'user_pinned',
      initialUtilityScore: 1.0,
      pinned: true,
      reason: 'Explicitly pinned by creator as a Golden Exemplar.',
    };
  }

  if (input.trigger === 'banger_result') {
    if (input.outcome === 'untested' || input.outcome !== 'banger') {
      return {
        qualified: false,
        reason: 'Only verified Banger outcomes qualify for banger_result Golden Exemplars.',
      };
    }
    if (!hasVerifiedOutcomeMetrics(input.metrics)) {
      return {
        qualified: false,
        reason: 'Anti-pollution gate: 0-metric or unverified drafts cannot become Golden Exemplars.',
      };
    }
    return {
      qualified: true,
      source: 'banger_result',
      initialUtilityScore: 0.95,
      pinned: false,
      reason: 'Verified Banger outcome with real post-publish metrics.',
    };
  }

  if (input.trigger === 'filmed_clean') {
    const stage = String(input.productionStage || '').trim().toLowerCase();
    const isFilmedOrPosted = stage === 'shot' || stage === 'edited' || stage === 'posted' || stage === 'filmed';
    if (!isFilmedOrPosted) {
      return {
        qualified: false,
        reason: 'Anti-pollution gate: unfilmed/untested draft cannot qualify for filmed_clean.',
      };
    }
    const churn = typeof input.overallChurnRatio === 'number' ? input.overallChurnRatio : 1;
    const score = typeof input.qualityAudit?.finalScore === 'number' ? input.qualityAudit.finalScore : 0;
    if (churn >= 0.25) {
      return {
        qualified: false,
        reason: `Edit churn (${Math.round(churn * 100)}%) is >= 25%; script was heavily rewritten.`,
      };
    }
    if (score < 85) {
      return {
        qualified: false,
        reason: `Quality audit score (${score}) is below 85 threshold.`,
      };
    }
    return {
      qualified: true,
      source: 'filmed_clean',
      initialUtilityScore: 0.78,
      pinned: false,
      reason: 'Marked filmed/posted with low edit churn (< 25%) and high quality audit score (>= 85).',
    };
  }

  return { qualified: false, reason: 'Unsupported qualification trigger.' };
}

export interface UpsertGoldenExemplarInput {
  userId: string;
  profileId: string;
  scriptId: string;
  title: string;
  structureArchetype?: string;
  format?: string;
  idealLength?: string;
  beats: Array<{
    section?: string;
    label?: string;
    spokenScript?: string;
    voiceover?: string;
    onScreenText?: string;
    visualCue?: string;
  }>;
  whyItWorked?: string;
  qualification: GoldenExemplarQualificationInput;
  supabase?: SupabaseClient | null;
}

export async function upsertGoldenExemplar(
  input: UpsertGoldenExemplarInput
): Promise<{
  saved: boolean;
  exemplar: GoldenExemplar | null;
  reason: string;
  prunedCount: number;
}> {
  const gate = evaluateGoldenExemplarQualification(input.qualification);
  if (!gate.qualified || !gate.source) {
    return { saved: false, exemplar: null, reason: gate.reason, prunedCount: 0 };
  }

  const db = resolveDb(input.supabase);
  if (!db || !input.userId || !input.scriptId) {
    return { saved: false, exemplar: null, reason: 'Missing database client or user context.', prunedCount: 0 };
  }

  const safeProfileId = (input.profileId || 'default').trim() || 'default';
  const nowIso = new Date().toISOString();
  const beatCadence = extractBeatCadenceExcerpts(input.beats);
  if (beatCadence.length === 0) {
    return { saved: false, exemplar: null, reason: 'Script has no beats to store.', prunedCount: 0 };
  }

  const archetype = inferStructureArchetype({
    structureArchetype: input.structureArchetype,
    format: input.format,
    title: input.title,
  });
  const factKey = buildExemplarFactKey(input.scriptId);
  const existingRows = await fetchActivePlaybookRows({
    userId: input.userId,
    profileId: safeProfileId,
    category: GOLDEN_EXEMPLAR_CATEGORY,
    supabase: db,
  });
  const existingMatch = existingRows
    .map(parseGoldenExemplarRow)
    .find((ex) => ex && ex.scriptId === input.scriptId);

  const pinned = Boolean(gate.pinned || existingMatch?.pinned);
  const utilityScore = clampUtility(
    Math.max(gate.initialUtilityScore ?? 0.8, existingMatch?.utilityScore ?? 0)
  );
  const core = {
    scriptId: input.scriptId,
    title: input.title.trim() || 'Untitled Script',
    structureArchetype: archetype,
    format: normalizeStructureArchetype(input.format, 'talking_head'),
    idealLength: (input.idealLength || '35-45s').trim().slice(0, 32),
    source: existingMatch?.source === 'user_pinned' ? 'user_pinned' : gate.source,
    beatCadence,
    whyItWorked:
      (input.whyItWorked || '').trim().slice(0, 260) ||
      (gate.source === 'banger_result'
        ? 'Verified high-performing Banger result.'
        : gate.source === 'filmed_clean'
          ? 'Filmed with minimal edits and strong quality score.'
          : 'Creator-pinned Golden Example.'),
    utilityScore,
    pinned,
  };

  const { data: upsertedRows, error } = await db
    .from('agent_episodic_memories')
    .upsert(
      [
        {
          user_id: input.userId,
          profile_id: safeProfileId,
          category: GOLDEN_EXEMPLAR_CATEGORY,
          fact_key: factKey,
          fact_text: serializeExemplarEnvelope(core),
          confidence: utilityScore,
          source_thread_id: null,
          expires_at: null,
          dismissed_at: null,
          created_at: existingMatch?.createdAt || nowIso,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'user_id,profile_id,fact_key' }
    )
    .select(
      'id, user_id, profile_id, category, fact_key, fact_text, confidence, source_thread_id, expires_at, dismissed_at, created_at, updated_at'
    );

  if (error) {
    return { saved: false, exemplar: null, reason: 'Database write failed.', prunedCount: 0 };
  }

  const savedRow = Array.isArray(upsertedRows)
    ? (upsertedRows[0] as PlaybookSupabaseRow | undefined)
    : undefined;
  const exemplar = savedRow
    ? parseGoldenExemplarRow(savedRow)
    : {
        id: factKey,
        userId: input.userId,
        profileId: safeProfileId,
        ...core,
        createdAt: existingMatch?.createdAt || nowIso,
        updatedAt: nowIso,
      };

  const prunedCount = await enforceProfileExemplarCap({
    userId: input.userId,
    profileId: safeProfileId,
    supabase: db,
  });

  invalidateBrainCache(input.userId, safeProfileId);
  return { saved: true, exemplar, reason: gate.reason, prunedCount };
}

export async function enforceProfileExemplarCap(params: {
  userId: string;
  profileId: string;
  maxExemplars?: number;
  supabase?: SupabaseClient | null;
}): Promise<number> {
  const db = resolveDb(params.supabase);
  if (!db || !params.userId) return 0;
  const safeProfileId = (params.profileId || 'default').trim() || 'default';
  const maxExemplars = params.maxExemplars ?? MAX_GOLDEN_EXEMPLARS_PER_PROFILE;

  const rows = await fetchActivePlaybookRows({
    userId: params.userId,
    profileId: safeProfileId,
    category: GOLDEN_EXEMPLAR_CATEGORY,
    supabase: db,
  });
  const exemplars = rows
    .map(parseGoldenExemplarRow)
    .filter((ex): ex is GoldenExemplar => Boolean(ex));

  if (exemplars.length <= maxExemplars) return 0;

  const unpinned = exemplars
    .filter((ex) => !ex.pinned)
    .sort((a, b) => {
      if (a.utilityScore !== b.utilityScore) return a.utilityScore - b.utilityScore;
      return a.updatedAt.localeCompare(b.updatedAt);
    });

  const excess = exemplars.length - maxExemplars;
  const toEvict = unpinned.slice(0, excess);
  if (toEvict.length === 0) return 0;

  const nowIso = new Date().toISOString();
  let pruned = 0;
  for (const ex of toEvict) {
    const { error } = await db
      .from('agent_episodic_memories')
      .update({ dismissed_at: nowIso, updated_at: nowIso })
      .eq('id', ex.id)
      .eq('user_id', params.userId)
      .eq('profile_id', safeProfileId);
    if (!error) pruned += 1;
  }
  return pruned;
}

export async function togglePinGoldenExemplar(params: {
  userId: string;
  profileId: string;
  scriptId: string;
  title: string;
  structureArchetype?: string;
  format?: string;
  idealLength?: string;
  beats: Array<{
    section?: string;
    label?: string;
    spokenScript?: string;
    voiceover?: string;
    onScreenText?: string;
    visualCue?: string;
  }>;
  whyItWorked?: string;
  /** Optional explicit desired state; if omitted, toggles current state */
  pinned?: boolean;
  supabase?: SupabaseClient | null;
}): Promise<{ pinned: boolean; exemplar: GoldenExemplar | null }> {
  const db = resolveDb(params.supabase);
  if (!db || !params.userId || !params.scriptId) {
    return { pinned: false, exemplar: null };
  }
  const safeProfileId = (params.profileId || 'default').trim() || 'default';
  const rows = await fetchActivePlaybookRows({
    userId: params.userId,
    profileId: safeProfileId,
    category: GOLDEN_EXEMPLAR_CATEGORY,
    supabase: db,
  });
  const existing = rows
    .map(parseGoldenExemplarRow)
    .find((ex) => ex && ex.scriptId === params.scriptId);

  const desiredPinned =
    typeof params.pinned === 'boolean' ? params.pinned : !(existing && existing.pinned);

  if (!desiredPinned && existing) {
    const nowIso = new Date().toISOString();
    if (existing.source === 'user_pinned') {
      await db
        .from('agent_episodic_memories')
        .update({ dismissed_at: nowIso, updated_at: nowIso })
        .eq('id', existing.id)
        .eq('user_id', params.userId)
        .eq('profile_id', safeProfileId);
      return { pinned: false, exemplar: null };
    }
    const updated: GoldenExemplar = { ...existing, pinned: false, updatedAt: nowIso };
    await db
      .from('agent_episodic_memories')
      .update({
        fact_text: serializeExemplarEnvelope(updated),
        updated_at: nowIso,
      })
      .eq('id', existing.id)
      .eq('user_id', params.userId)
      .eq('profile_id', safeProfileId);
    return { pinned: false, exemplar: updated };
  }

  const res = await upsertGoldenExemplar({
    userId: params.userId,
    profileId: safeProfileId,
    scriptId: params.scriptId,
    title: params.title,
    structureArchetype: params.structureArchetype,
    format: params.format,
    idealLength: params.idealLength,
    beats: params.beats,
    whyItWorked: params.whyItWorked,
    qualification: { trigger: 'user_pinned' },
    supabase: db,
  });
  return { pinned: res.saved, exemplar: res.exemplar };
}

function formatExemplarForPrompt(ex: GoldenExemplar, maxBeats = 6, maxWordsPerBeat = 24): string {
  const cadence = ex.beatCadence
    .slice(0, maxBeats)
    .map((b, idx) => `  ${idx + 1}. [${b.label}] ${truncateWords(b.excerpt, maxWordsPerBeat)}`)
    .join('\n');
  const why = ex.whyItWorked ? ` | Why it worked: ${truncateWords(ex.whyItWorked, 18)}` : '';
  return `- "${ex.title}" (${ex.structureArchetype}, ${ex.format}, ${ex.idealLength}${why})\n${cadence}`;
}

export function formatScriptPlaybookPromptBlock(params: {
  structureArchetype: string;
  learnedRules: ScriptPlaybookRule[];
  goldenExemplars: GoldenExemplar[];
}): { promptBlock: string; boundedExemplars: GoldenExemplar[]; estimatedExemplarTokens: number } {
  const { learnedRules, goldenExemplars } = params;
  if (learnedRules.length === 0 && goldenExemplars.length === 0) {
    return { promptBlock: '', boundedExemplars: [], estimatedExemplarTokens: 0 };
  }

  const lines: string[] = [
    'CREATOR SELF-TEACHING PLAYBOOK (DYNAMIC LEARNED PREFERENCES — STRICTLY APPLY THESE):',
  ];

  if (learnedRules.length > 0) {
    lines.push('LEARNED CRAFT & VOICE RULES:');
    for (const rule of learnedRules.slice(0, MAX_RETRIEVED_RULES)) {
      const scopeTag =
        rule.structureArchetype === 'all' ? 'voice' : `archetype:${rule.structureArchetype}`;
      const avoid = rule.antiPattern ? ` (AVOID: ${rule.antiPattern})` : '';
      lines.push(`- [${scopeTag}] ${rule.ruleText}${avoid}`);
    }
  }

  // Strictly enforce <= 450 token budget for Golden Exemplars
  const boundedExemplars: GoldenExemplar[] = [];
  const exemplarStrings: string[] = [];
  let runningTokens = 0;

  for (const ex of goldenExemplars.slice(0, MAX_RETRIEVED_EXEMPLARS)) {
    let candidate = formatExemplarForPrompt(ex, 6, 24);
    let candidateTokens = estimateTokens(candidate);
    if (runningTokens + candidateTokens > MAX_EXEMPLAR_CONTEXT_TOKENS) {
      // Try tighter truncation before dropping
      candidate = formatExemplarForPrompt(ex, 4, 14);
      candidateTokens = estimateTokens(candidate);
    }
    if (runningTokens + candidateTokens > MAX_EXEMPLAR_CONTEXT_TOKENS) {
      continue;
    }
    boundedExemplars.push(ex);
    exemplarStrings.push(candidate);
    runningTokens += candidateTokens;
  }

  if (exemplarStrings.length > 0) {
    lines.push('GOLDEN EXEMPLAR CADENCE (MATCH PACING & SPECIFICITY, NEVER COPY VERBATIM):');
    lines.push(...exemplarStrings);
  }

  return {
    promptBlock: lines.join('\n'),
    boundedExemplars,
    estimatedExemplarTokens: runningTokens,
  };
}

/**
 * Structure-matched retrieval with strict per-user isolation and context budget:
 * - <= 6 learned rules prioritized by exact structureArchetype > 'all', pinned DESC, utilityScore DESC, evidenceCount DESC
 * - <= 2 Golden Exemplars matching structureArchetype (fallback: top 1 pinned/banger in same format), capped at <= 450 tokens
 */
export async function getScriptLearningContext(params: {
  userId: string;
  profileId: string;
  structureArchetype?: string | null;
  format?: string | null;
  trackRetrieval?: boolean;
  supabase?: SupabaseClient | null;
}): Promise<ScriptLearningContext> {
  const archetype = normalizeStructureArchetype(params.structureArchetype, 'general_short_form');
  const format = normalizeStructureArchetype(params.format, 'talking_head');
  const db = resolveDb(params.supabase);

  if (!db || !params.userId) {
    return {
      structureArchetype: archetype,
      learnedRules: [],
      goldenExemplars: [],
      appliedRuleIds: [],
      promptBlock: '',
      estimatedExemplarTokens: 0,
    };
  }

  const safeProfileId = (params.profileId || 'default').trim() || 'default';
  const rows = await fetchActivePlaybookRows({
    userId: params.userId,
    profileId: safeProfileId,
    supabase: db,
  });

  const allRules = rows
    .filter((r) => r.category === SCRIPT_RULE_CATEGORY)
    .map(parsePlaybookRuleRow)
    .filter((r): r is ScriptPlaybookRule => Boolean(r));

  const eligibleRules = allRules.filter(
    (r) => r.structureArchetype === archetype || r.structureArchetype === 'all'
  );

  eligibleRules.sort((a, b) => {
    const aExact = a.structureArchetype === archetype ? 1 : 0;
    const bExact = b.structureArchetype === archetype ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.utilityScore !== b.utilityScore) return b.utilityScore - a.utilityScore;
    if (a.evidenceCount !== b.evidenceCount) return b.evidenceCount - a.evidenceCount;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  const selectedRules = eligibleRules.slice(0, MAX_RETRIEVED_RULES);

  const allExemplars = rows
    .filter((r) => r.category === GOLDEN_EXEMPLAR_CATEGORY)
    .map(parseGoldenExemplarRow)
    .filter((ex): ex is GoldenExemplar => Boolean(ex));

  const sortExemplars = (list: GoldenExemplar[]) =>
    [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.utilityScore !== b.utilityScore) return b.utilityScore - a.utilityScore;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  const exactExemplars = sortExemplars(
    allExemplars.filter((ex) => ex.structureArchetype === archetype)
  ).slice(0, MAX_RETRIEVED_EXEMPLARS);

  let candidateExemplars = exactExemplars;
  if (candidateExemplars.length === 0) {
    const sameFormatFallback = sortExemplars(
      allExemplars.filter(
        (ex) =>
          ex.format === format && (ex.pinned || ex.source === 'banger_result')
      )
    ).slice(0, 1);
    candidateExemplars = sameFormatFallback;
  }

  const { promptBlock, boundedExemplars, estimatedExemplarTokens } =
    formatScriptPlaybookPromptBlock({
      structureArchetype: archetype,
      learnedRules: selectedRules,
      goldenExemplars: candidateExemplars,
    });

  // Track retrieval counts on applied rules for Part 3 memory governance
  if (params.trackRetrieval !== false && selectedRules.length > 0) {
    const nowIso = new Date().toISOString();
    await Promise.all(
      selectedRules.map(async (rule) => {
        const incremented: ScriptPlaybookRule = {
          ...rule,
          timesRetrieved: rule.timesRetrieved + 1,
          updatedAt: nowIso,
        };
        await db
          .from('agent_episodic_memories')
          .update({
            fact_text: serializeRuleEnvelope(incremented),
            updated_at: nowIso,
          })
          .eq('id', rule.id)
          .eq('user_id', params.userId)
          .eq('profile_id', safeProfileId);
      })
    ).catch(() => {});
  }

  return {
    structureArchetype: archetype,
    learnedRules: selectedRules,
    goldenExemplars: boundedExemplars,
    appliedRuleIds: selectedRules.map((r) => r.id),
    promptBlock,
    estimatedExemplarTokens,
  };
}

/**
 * PART 3 — MEMORY GOVERNANCE: Utility scoring, decay & automatic pruning.
 * - overallChurnRatio < 0.20 OR outcome === 'banger': +0.08 utility (max 1.0), keptCount += 1
 * - overallChurnRatio > 0.50 OR outcome === 'flop': -0.12 utility (min 0.05) on UNPINNED rules, rewrittenCount += 1
 * - Auto-prunes unpinned rules when timesRetrieved >= 3 && utilityScore < 0.25
 * - NEVER auto-deletes pinned === true rules
 */
export async function recordAppliedRulesFeedback(params: {
  userId: string;
  profileId: string;
  appliedRuleIds: string[];
  overallChurnRatio?: number | null;
  outcome?: 'untested' | 'banger' | 'solid' | 'flop' | string | null;
  supabase?: SupabaseClient | null;
}): Promise<{ updatedCount: number; prunedIds: string[] }> {
  const db = resolveDb(params.supabase);
  const uniqueIds = Array.from(
    new Set((params.appliedRuleIds || []).filter((id) => typeof id === 'string' && id.trim()))
  );
  if (!db || !params.userId || uniqueIds.length === 0) {
    return { updatedCount: 0, prunedIds: [] };
  }

  const isPositive =
    (typeof params.overallChurnRatio === 'number' && params.overallChurnRatio < 0.2) ||
    params.outcome === 'banger';
  const isNegative =
    !isPositive &&
    ((typeof params.overallChurnRatio === 'number' && params.overallChurnRatio > 0.5) ||
      params.outcome === 'flop');

  if (!isPositive && !isNegative) {
    return { updatedCount: 0, prunedIds: [] };
  }

  const safeProfileId = (params.profileId || 'default').trim() || 'default';
  const rows = await fetchActivePlaybookRows({
    userId: params.userId,
    profileId: safeProfileId,
    category: SCRIPT_RULE_CATEGORY,
    supabase: db,
  });

  const targetSet = new Set(uniqueIds);
  const matched = rows
    .map(parsePlaybookRuleRow)
    .filter((r): r is ScriptPlaybookRule => Boolean(r && targetSet.has(r.id)));

  const nowIso = new Date().toISOString();
  let updatedCount = 0;
  const prunedIds: string[] = [];

  for (const rule of matched) {
    let nextUtility = rule.utilityScore;
    let nextKept = rule.keptCount;
    let nextRewritten = rule.rewrittenCount;

    if (isPositive) {
      nextUtility = clampUtility(Math.min(1.0, rule.utilityScore + 0.08));
      nextKept += 1;
    } else if (isNegative) {
      nextRewritten += 1;
      if (!rule.pinned) {
        nextUtility = clampUtility(Math.max(0.05, rule.utilityScore - 0.12));
      }
    }

    const shouldPrune =
      !rule.pinned &&
      rule.timesRetrieved >= MIN_PRUNE_RETRIEVALS &&
      nextUtility < PRUNE_UTILITY_THRESHOLD;

    const updatedRule: ScriptPlaybookRule = {
      ...rule,
      utilityScore: nextUtility,
      keptCount: nextKept,
      rewrittenCount: nextRewritten,
      updatedAt: nowIso,
    };

    const { error } = await db
      .from('agent_episodic_memories')
      .update({
        fact_text: serializeRuleEnvelope(updatedRule),
        confidence: nextUtility,
        ...(shouldPrune ? { dismissed_at: nowIso } : {}),
        updated_at: nowIso,
      })
      .eq('id', rule.id)
      .eq('user_id', params.userId)
      .eq('profile_id', safeProfileId);

    if (!error) {
      updatedCount += 1;
      if (shouldPrune) prunedIds.push(rule.id);
    }
  }

  if (updatedCount > 0) {
    invalidateBrainCache(params.userId, safeProfileId);
  }

  return { updatedCount, prunedIds };
}

/**
 * Outcome loop hook called after verified post-publish Results analysis:
 * - Strictly enforces Brain V2 Hand 4B anti-pollution invariant (Untested / 0-metric drafts NEVER write!).
 * - Tags winning_pattern / flop_guardrail rules with structureArchetype.
 * - Auto-promotes verified Bangers to Golden Exemplars (utilityScore: 0.95).
 * - Feeds Banger/Flop outcomes back into recordAppliedRulesFeedback.
 */
export async function recordScriptOutcomeMemory(params: {
  userId: string;
  profileId: string;
  scriptId: string;
  title: string;
  structureArchetype?: string;
  format?: string;
  idealLength?: string;
  beats?: Array<{
    section?: string;
    label?: string;
    spokenScript?: string;
    voiceover?: string;
    onScreenText?: string;
    visualCue?: string;
  }>;
  outcome: 'untested' | 'banger' | 'solid' | 'flop' | string;
  metrics?: {
    views?: number;
    likes?: number;
    comments?: number;
    saves?: number;
    shares?: number;
    followersGained?: number;
  } | null;
  reusableRules?: string[];
  whatDidNotWork?: string[];
  whyItWorked?: string;
  appliedRuleIds?: string[];
  supabase?: SupabaseClient | null;
}): Promise<{
  skipped: boolean;
  reason?: string;
  rulesSaved: number;
  exemplarSaved: boolean;
}> {
  if (params.outcome === 'untested') {
    return {
      skipped: true,
      reason: 'Anti-pollution gate: untested drafts never write outcome rules or Golden Exemplars.',
      rulesSaved: 0,
      exemplarSaved: false,
    };
  }

  const hasMetrics = hasVerifiedOutcomeMetrics(params.metrics);
  if (!hasMetrics) {
    return {
      skipped: true,
      reason: 'Anti-pollution gate: real post-publish metrics (> 0) are required before writing outcome memory.',
      rulesSaved: 0,
      exemplarSaved: false,
    };
  }

  const db = resolveDb(params.supabase);
  if (!db || !params.userId) {
    return { skipped: true, reason: 'Missing DB or user context.', rulesSaved: 0, exemplarSaved: false };
  }

  const archetype = inferStructureArchetype({
    structureArchetype: params.structureArchetype,
    format: params.format,
    title: params.title,
  });

  let rulesSaved = 0;
  let exemplarSaved = false;

  if (params.outcome === 'banger') {
    const candidateRules = (params.reusableRules || [])
      .map((r) => String(r || '').trim())
      .filter((r) => r.length >= 12)
      .slice(0, 2);

    for (const ruleText of candidateRules) {
      const res = await upsertPlaybookRule({
        userId: params.userId,
        profileId: params.profileId,
        ruleText,
        scope: 'structure_beat',
        structureArchetype: archetype,
        source: 'banger_result',
        confidence: 0.88,
        utilityScore: 0.9,
        supabase: db,
      });
      if (res.action !== 'skipped') rulesSaved += 1;
    }

    if (params.beats && params.beats.length > 0) {
      const exRes = await upsertGoldenExemplar({
        userId: params.userId,
        profileId: params.profileId,
        scriptId: params.scriptId,
        title: params.title,
        structureArchetype: archetype,
        format: params.format,
        idealLength: params.idealLength,
        beats: params.beats,
        whyItWorked: params.whyItWorked,
        qualification: {
          trigger: 'banger_result',
          outcome: 'banger',
          metrics: params.metrics,
        },
        supabase: db,
      });
      exemplarSaved = exRes.saved;
    }
  } else if (params.outcome === 'flop') {
    const guardrails = (params.whatDidNotWork || params.reusableRules || [])
      .map((r) => String(r || '').trim())
      .filter((r) => r.length >= 12)
      .slice(0, 2);

    for (const issue of guardrails) {
      const ruleText = issue.toLowerCase().startsWith('avoid')
        ? issue
        : `Avoid this pattern on ${archetype.replace(/_/g, ' ')} scripts: ${issue}`;
      const res = await upsertPlaybookRule({
        userId: params.userId,
        profileId: params.profileId,
        ruleText,
        antiPattern: issue.slice(0, 140),
        scope: 'structure_beat',
        structureArchetype: archetype,
        source: 'flop_guardrail',
        confidence: 0.82,
        utilityScore: 0.82,
        supabase: db,
      });
      if (res.action !== 'skipped') rulesSaved += 1;
    }
  }

  if (params.appliedRuleIds && params.appliedRuleIds.length > 0) {
    await recordAppliedRulesFeedback({
      userId: params.userId,
      profileId: params.profileId,
      appliedRuleIds: params.appliedRuleIds,
      outcome: params.outcome,
      supabase: db,
    });
  }

  return { skipped: false, rulesSaved, exemplarSaved };
}

export async function listScriptPlaybook(params: {
  userId: string;
  profileId: string;
  supabase?: SupabaseClient | null;
}): Promise<ScriptPlaybookResponse> {
  const db = resolveDb(params.supabase);
  if (!db || !params.userId) {
    return {
      ok: true,
      rules: [],
      exemplars: [],
      stats: { totalRules: 0, totalExemplars: 0, rulesAppliedCount: 0 },
    };
  }

  const safeProfileId = (params.profileId || 'default').trim() || 'default';
  const rows = await fetchActivePlaybookRows({
    userId: params.userId,
    profileId: safeProfileId,
    supabase: db,
  });

  const rules = rows
    .filter((r) => r.category === SCRIPT_RULE_CATEGORY)
    .map(parsePlaybookRuleRow)
    .filter((r): r is ScriptPlaybookRule => Boolean(r))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.utilityScore !== b.utilityScore) return b.utilityScore - a.utilityScore;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  const exemplars = rows
    .filter((r) => r.category === GOLDEN_EXEMPLAR_CATEGORY)
    .map(parseGoldenExemplarRow)
    .filter((ex): ex is GoldenExemplar => Boolean(ex))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.utilityScore !== b.utilityScore) return b.utilityScore - a.utilityScore;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  const rulesAppliedCount = rules.reduce((sum, r) => sum + r.timesRetrieved, 0);

  return {
    ok: true,
    rules,
    exemplars,
    stats: {
      totalRules: rules.length,
      totalExemplars: exemplars.length,
      rulesAppliedCount,
    },
  };
}

export async function updateScriptPlaybookItem(params: {
  userId: string;
  profileId: string;
  id: string;
  pinned?: boolean;
  ruleText?: string;
  antiPattern?: string;
  supabase?: SupabaseClient | null;
}): Promise<{ kind: 'rule'; item: ScriptPlaybookRule } | { kind: 'exemplar'; item: GoldenExemplar } | null> {
  const db = resolveDb(params.supabase);
  if (!db || !params.userId || !params.id) return null;
  const safeProfileId = (params.profileId || 'default').trim() || 'default';

  const { data, error } = await db
    .from('agent_episodic_memories')
    .select(
      'id, user_id, profile_id, category, fact_key, fact_text, confidence, source_thread_id, expires_at, dismissed_at, created_at, updated_at'
    )
    .eq('id', params.id)
    .eq('user_id', params.userId)
    .eq('profile_id', safeProfileId)
    .is('dismissed_at', null)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as PlaybookSupabaseRow;
  const nowIso = new Date().toISOString();

  if (row.category === SCRIPT_RULE_CATEGORY) {
    const parsed = parsePlaybookRuleRow(row);
    if (!parsed) return null;
    const nextRuleText =
      typeof params.ruleText === 'string' && params.ruleText.trim().length >= 6
        ? params.ruleText.trim().replace(/\s+/g, ' ').slice(0, 280)
        : parsed.ruleText;
    const nextAntiPattern =
      typeof params.antiPattern === 'string'
        ? params.antiPattern.trim().slice(0, 160)
        : parsed.antiPattern;
    const nextPinned = typeof params.pinned === 'boolean' ? params.pinned : parsed.pinned;
    const nextUtility = nextPinned ? Math.max(parsed.utilityScore, 0.9) : parsed.utilityScore;
    const updated: ScriptPlaybookRule = {
      ...parsed,
      ruleText: nextRuleText,
      antiPattern: nextAntiPattern,
      pinned: nextPinned,
      utilityScore: clampUtility(nextUtility),
      updatedAt: nowIso,
    };

    const { error: updErr } = await db
      .from('agent_episodic_memories')
      .update({
        fact_text: serializeRuleEnvelope(updated),
        confidence: updated.utilityScore,
        updated_at: nowIso,
      })
      .eq('id', row.id)
      .eq('user_id', params.userId)
      .eq('profile_id', safeProfileId);

    if (updErr) return null;
    invalidateBrainCache(params.userId, safeProfileId);
    return { kind: 'rule', item: updated };
  }

  if (row.category === GOLDEN_EXEMPLAR_CATEGORY) {
    const parsed = parseGoldenExemplarRow(row);
    if (!parsed) return null;
    const nextPinned = typeof params.pinned === 'boolean' ? params.pinned : parsed.pinned;
    const updated: GoldenExemplar = {
      ...parsed,
      pinned: nextPinned,
      updatedAt: nowIso,
    };

    const { error: updErr } = await db
      .from('agent_episodic_memories')
      .update({
        fact_text: serializeExemplarEnvelope(updated),
        updated_at: nowIso,
      })
      .eq('id', row.id)
      .eq('user_id', params.userId)
      .eq('profile_id', safeProfileId);

    if (updErr) return null;
    invalidateBrainCache(params.userId, safeProfileId);
    return { kind: 'exemplar', item: updated };
  }

  return null;
}

export async function deleteScriptPlaybookItem(params: {
  userId: string;
  profileId: string;
  id: string;
  supabase?: SupabaseClient | null;
}): Promise<boolean> {
  const db = resolveDb(params.supabase);
  if (!db || !params.userId || !params.id) return false;
  const safeProfileId = (params.profileId || 'default').trim() || 'default';

  // Verify ownership + playbook category before deleting
  const { data: existing, error: fetchErr } = await db
    .from('agent_episodic_memories')
    .select('id, category')
    .eq('id', params.id)
    .eq('user_id', params.userId)
    .eq('profile_id', safeProfileId)
    .in('category', [SCRIPT_RULE_CATEGORY, GOLDEN_EXEMPLAR_CATEGORY])
    .maybeSingle();

  if (fetchErr || !existing) return false;

  const { error: delErr } = await db
    .from('agent_episodic_memories')
    .delete()
    .eq('id', params.id)
    .eq('user_id', params.userId)
    .eq('profile_id', safeProfileId);

  if (!delErr) {
    invalidateBrainCache(params.userId, safeProfileId);
  }
  return !delErr;
}

/**
 * Loads top active creator-wide voice & style habits learned from script edits so
 * Copilot, Carousel Studio, Storyboard, and Brainstorm all inherit the creator's exact voice refinements.
 */
export async function listActiveVoiceStyleRules(params: {
  userId: string;
  profileId: string;
  limit?: number;
  supabase?: SupabaseClient | null;
}): Promise<ScriptPlaybookRule[]> {
  const db = resolveDb(params.supabase);
  const limit = Math.max(1, Math.min(8, Math.round(Number(params.limit || 4))));
  if (!db || !params.userId) return [];

  const safeProfileId = (params.profileId || 'default').trim() || 'default';
  const rows = await fetchActivePlaybookRows({
    userId: params.userId,
    profileId: safeProfileId,
    category: SCRIPT_RULE_CATEGORY,
    supabase: db,
  });

  return rows
    .map(parsePlaybookRuleRow)
    .filter(
      (r): r is ScriptPlaybookRule =>
        Boolean(r && r.scope === 'voice_style' && (r.pinned || r.utilityScore >= 0.45))
    )
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.utilityScore !== b.utilityScore) return b.utilityScore - a.utilityScore;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, limit);
}

export function formatVoicePlaybookRulesPromptBlock(
  rules: ScriptPlaybookRule[],
  maxItems = 4
): string {
  if (!Array.isArray(rules) || rules.length === 0) return '';
  const limit = Math.max(1, Math.min(8, Math.round(Number(maxItems || 4))));
  const header =
    'LEARNED VOICE & EDIT HABITS (distilled from how this creator actually rewrites drafts; apply across all copy):';
  const lines: string[] = [header];
  let totalChars = header.length;

  for (const rule of rules.slice(0, limit)) {
    const cleanRule = String(rule.ruleText || '').trim().slice(0, 180);
    if (!cleanRule) continue;
    const anti = rule.antiPattern
      ? ` (Avoid: ${String(rule.antiPattern).trim().slice(0, 80)})`
      : '';
    const line = `- ${cleanRule}${anti}`;
    if (totalChars + line.length + 1 > 900) break;
    lines.push(line);
    totalChars += line.length + 1;
  }

  return lines.length > 1 ? lines.join('\n') : '';
}
