export type ScriptPlaybookRuleScope = 'voice_style' | 'structure_beat';

export type ScriptPlaybookRuleSource =
  | 'edit_learned'
  | 'quick_rewrite'
  | 'banger_result'
  | 'flop_guardrail'
  | 'manual';

export type GoldenExemplarSource = 'banger_result' | 'filmed_clean' | 'user_pinned';

export interface ScriptInitialBeatSnapshot {
  id?: string;
  beatIndex?: number;
  index?: number;
  label: string;
  spokenScript: string;
  onScreenText?: string;
  visualCue?: string;
}

export interface ScriptQualityAuditSnapshot {
  initialScore?: number;
  finalScore?: number;
  revised?: boolean;
  fixedViolations?: string[];
  checkedAt?: string;
  breakdown?: {
    beat1HookFidelity: number;
    beatJobAlignment: number;
    transitionContinuity: number;
    voiceAndAntiCliche: number;
    runtimeWordBudget: number;
  };
  remainingViolations?: string[];
  verdict?: string;
  notes?: string[];
  auditedAt?: string;
}

export interface ScriptPlaybookRule {
  id: string;
  userId: string;
  profileId: string;
  ruleText: string;
  antiPattern: string;
  scope: ScriptPlaybookRuleScope;
  /** Exact structure archetype slug (e.g. 'experiment_verdict') or 'all' for universal voice rules */
  structureArchetype: string;
  source: ScriptPlaybookRuleSource;
  confidence: number;
  utilityScore: number;
  evidenceCount: number;
  timesRetrieved: number;
  keptCount: number;
  rewrittenCount: number;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GoldenExemplarBeatExcerpt {
  index: number;
  label: string;
  /** Compact excerpt capped at <= 24 words for strict token efficiency */
  excerpt: string;
}

export interface GoldenExemplar {
  id: string;
  userId: string;
  profileId: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface ScriptEditBeatDiff {
  beatIndex: number;
  label: string;
  beforeText: string;
  afterText: string;
  tokenChurnRatio: number;
  wordsChanged: number;
}

export interface ScriptEditDiffResult {
  overallChurnRatio: number;
  wordsChanged: number;
  changedBeats: ScriptEditBeatDiff[];
  diffHash: string;
}

export interface ScriptLearningContext {
  structureArchetype: string;
  learnedRules: ScriptPlaybookRule[];
  goldenExemplars: GoldenExemplar[];
  appliedRuleIds: string[];
  promptBlock: string;
  estimatedExemplarTokens: number;
}

export interface ScriptPlaybookStats {
  totalRules: number;
  totalExemplars: number;
  rulesAppliedCount: number;
}

export interface ScriptPlaybookResponse {
  ok: true;
  rules: ScriptPlaybookRule[];
  exemplars: GoldenExemplar[];
  stats: ScriptPlaybookStats;
}
