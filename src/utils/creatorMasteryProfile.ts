/**
 * Shared Pure 5-Archetype & 6-Competency / 3-Tier Mastery Adaptation Model.
 *
 * Isomorphic zero-dependency TypeScript — imported cleanly by both client UI
 * (`ProfileVoiceDnaView`, `ScriptStudioView`, `ScriptPreFlightDrawer`) and Node 22
 * server routes (`server.ts`, `server/briefCopilotService.ts`, `server/preFlightRubric.ts`).
 */

export type CreatorArchetypeId =
  | 'complete_beginner'
  | 'part_time_builder'
  | 'plateaued_intermediate'
  | 'personal_brand_multipillar'
  | 'monetizing_coach_founder';

export interface CreatorArchetypeOption {
  id: CreatorArchetypeId;
  label: string;
  shortLabel: string;
  stageBadge: string;
  description: string;
  coachingDirective: string;
}

export const CREATOR_ARCHETYPE_OPTIONS: readonly CreatorArchetypeOption[] = Object.freeze([
  {
    id: 'complete_beginner',
    label: 'Complete Beginner',
    shortLabel: 'Beginner',
    stageBadge: '0–1K',
    description: 'Building shipping reps, overcoming camera friction, and using honest process proof.',
    coachingDirective: 'prioritize shipping reps & process proof; keep setups dead simple',
  },
  {
    id: 'part_time_builder',
    label: 'Part-Time Builder',
    shortLabel: 'Part-Time',
    stageBadge: '9–5 / 10h Shift',
    description: 'Protecting tight time windows with batch efficiency and low-friction filming.',
    coachingDirective: 'protect tight time windows; optimize batching & 1-setup filming',
  },
  {
    id: 'plateaued_intermediate',
    label: 'Plateaued Intermediate',
    shortLabel: 'Plateaued',
    stageBadge: '5K–50K',
    description: 'Breaking view ceilings by sharpening Frame-1 hooks, 3–7s bridges, and Sends/Reach.',
    coachingDirective: 'target hook scroll-stop, 3-7s bridge proof & Sends/Reach',
  },
  {
    id: 'personal_brand_multipillar',
    label: 'Personal-Brand / Multi-Pillar',
    shortLabel: 'Multi-Pillar',
    stageBadge: 'Story-Led',
    description: 'Unifying lifestyle, craft, and education through a sharp point of view with zero pillar bleed.',
    coachingDirective: 'unify pillars via story & POV; enforce Active Topic Lock',
  },
  {
    id: 'monetizing_coach_founder',
    label: 'Monetizing Coach / Founder',
    shortLabel: 'Coach / Founder',
    stageBadge: 'Leads & Trust',
    description: 'Driving trust, saves, DM leads, and authority conversions with zero rage-bait.',
    coachingDirective: 'optimize trust, saves & DM leads; zero rage-bait or vanity fluff',
  },
]);

const VALID_ARCHETYPE_IDS = new Set<string>(CREATOR_ARCHETYPE_OPTIONS.map((o) => o.id));

export type DailyTimeWindowMin = 20 | 30 | 60 | 90;
export const DAILY_TIME_WINDOW_OPTIONS: readonly DailyTimeWindowMin[] = Object.freeze([
  20, 30, 60, 90,
]);

export type WeeklyShootStyle = 'daily_sprint' | 'weekend_batch';
export const WEEKLY_SHOOT_STYLE_OPTIONS: readonly {
  id: WeeklyShootStyle;
  label: string;
  hint: string;
}[] = Object.freeze([
  { id: 'daily_sprint', label: 'Daily Sprint', hint: 'Short daily shoot/post loops' },
  { id: 'weekend_batch', label: 'Weekend Batch', hint: 'Batch-film 3–5 Reels in 1 block' },
]);

export type MasteryVerbosityMode =
  | 'novice_full'
  | 'developing_fading'
  | 'mastered_shorthand';

export type VerbosityOverrideMode = 'auto' | MasteryVerbosityMode;

export type SkillCompetencyKey =
  | 'hook_craft'
  | 'bridge_retention'
  | 'causal_storytelling'
  | 'funnel_persuasion'
  | 'spoken_anti_slop'
  | 'workflow_chaining';

export const SKILL_COMPETENCY_KEYS: readonly SkillCompetencyKey[] = Object.freeze([
  'hook_craft',
  'bridge_retention',
  'causal_storytelling',
  'funnel_persuasion',
  'spoken_anti_slop',
  'workflow_chaining',
]);

export const SKILL_COMPETENCY_LABELS: Readonly<Record<SkillCompetencyKey, string>> = Object.freeze({
  hook_craft: 'Hook Craft',
  bridge_retention: '3–7s Bridge',
  causal_storytelling: 'Causal & Pace',
  funnel_persuasion: 'Funnel & Psych',
  spoken_anti_slop: 'Spoken Purity',
  workflow_chaining: 'Visual & CTA',
});

export type SkillMasteryProfile = Record<SkillCompetencyKey, number>;

export const DEFAULT_SKILL_MASTERY_PROFILE: Readonly<SkillMasteryProfile> = Object.freeze({
  hook_craft: 25,
  bridge_retention: 25,
  causal_storytelling: 25,
  funnel_persuasion: 25,
  spoken_anti_slop: 25,
  workflow_chaining: 25,
});

export const MAX_ARCHETYPE_MASTERY_PROMPT_CHARS = 220;

export interface CreatorMasterySettings {
  creatorArchetype: CreatorArchetypeId;
  dailyTimeWindowMin: DailyTimeWindowMin;
  weeklyShootStyle: WeeklyShootStyle;
  coachingVerbosityOverride: VerbosityOverrideMode;
  skillMastery: SkillMasteryProfile;
  verifiedAudienceProofs: string[];
}

export function normalizeCreatorArchetype(raw: unknown): CreatorArchetypeId {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (VALID_ARCHETYPE_IDS.has(val)) {
    return val as CreatorArchetypeId;
  }
  return 'complete_beginner';
}

export function normalizeDailyTimeWindowMin(raw: unknown): DailyTimeWindowMin {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 60;
  let best: DailyTimeWindowMin = 60;
  let bestDiff = Infinity;
  for (const opt of DAILY_TIME_WINDOW_OPTIONS) {
    const diff = Math.abs(opt - n);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = opt;
    }
  }
  return best;
}

export function normalizeWeeklyShootStyle(raw: unknown): WeeklyShootStyle {
  return raw === 'daily_sprint' ? 'daily_sprint' : 'weekend_batch';
}

export function normalizeVerbosityOverride(raw: unknown): VerbosityOverrideMode {
  if (
    raw === 'novice_full' ||
    raw === 'developing_fading' ||
    raw === 'mastered_shorthand' ||
    raw === 'auto'
  ) {
    return raw;
  }
  return 'auto';
}

function clampScore(raw: unknown, fallback = 25): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function normalizeSkillMasteryProfile(raw: unknown): SkillMasteryProfile {
  const rec =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    hook_craft: clampScore(rec.hook_craft, 25),
    bridge_retention: clampScore(rec.bridge_retention, 25),
    causal_storytelling: clampScore(rec.causal_storytelling, 25),
    funnel_persuasion: clampScore(rec.funnel_persuasion, 25),
    spoken_anti_slop: clampScore(rec.spoken_anti_slop, 25),
    workflow_chaining: clampScore(rec.workflow_chaining, 25),
  };
}

export function normalizeVerifiedAudienceProofs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const clean = typeof item === 'string' ? item.replace(/\s+/g, ' ').trim().slice(0, 90) : '';
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

export function extractCreatorMasterySettings(rawDna: unknown): CreatorMasterySettings {
  const obj =
    rawDna && typeof rawDna === 'object' && !Array.isArray(rawDna)
      ? (rawDna as Record<string, unknown>)
      : {};
  const pers =
    obj.personalization && typeof obj.personalization === 'object'
      ? (obj.personalization as Record<string, unknown>)
      : null;
  const aiWs =
    pers?.aiWorkspace && typeof pers.aiWorkspace === 'object'
      ? (pers.aiWorkspace as Record<string, unknown>)
      : obj.aiWorkspace && typeof obj.aiWorkspace === 'object'
        ? (obj.aiWorkspace as Record<string, unknown>)
        : obj;

  return {
    creatorArchetype: normalizeCreatorArchetype(aiWs.creatorArchetype ?? obj.creatorArchetype),
    dailyTimeWindowMin: normalizeDailyTimeWindowMin(
      aiWs.dailyTimeWindowMin ?? obj.dailyTimeWindowMin
    ),
    weeklyShootStyle: normalizeWeeklyShootStyle(aiWs.weeklyShootStyle ?? obj.weeklyShootStyle),
    coachingVerbosityOverride: normalizeVerbosityOverride(
      aiWs.coachingVerbosityOverride ?? obj.coachingVerbosityOverride
    ),
    skillMastery: normalizeSkillMasteryProfile(aiWs.skillMastery ?? obj.skillMastery),
    verifiedAudienceProofs: normalizeVerifiedAudienceProofs(
      aiWs.verifiedAudienceProofs ?? obj.verifiedAudienceProofs
    ),
  };
}

/**
 * 3-Tier Mastery Verbosity mapping:
 * - 0–39: `novice_full` (2–3 sentence micro-lessons explaining why + exact tool link)
 * - 40–74: `developing_fading` (1–2 sentences naming the leak + 1-line surgical fix)
 * - 75–100: `mastered_shorthand` (<= 15 words peer editorial shorthand, zero tutorial tone)
 */
export function resolveMasteryVerbosity(score: number): MasteryVerbosityMode {
  const clamped = clampScore(score, 25);
  if (clamped >= 75) return 'mastered_shorthand';
  if (clamped >= 40) return 'developing_fading';
  return 'novice_full';
}

export function resolveEffectiveVerbosity(
  profile: SkillMasteryProfile | null | undefined,
  override?: VerbosityOverrideMode | null
): {
  mode: MasteryVerbosityMode;
  avgScore: number;
  weakestKey: SkillCompetencyKey;
  weakestScore: number;
} {
  const normalized = normalizeSkillMasteryProfile(profile);
  let total = 0;
  let weakestKey: SkillCompetencyKey = 'hook_craft';
  let weakestScore = 101;
  for (const key of SKILL_COMPETENCY_KEYS) {
    const val = normalized[key];
    total += val;
    if (val < weakestScore) {
      weakestScore = val;
      weakestKey = key;
    }
  }
  const avgScore = Math.round(total / SKILL_COMPETENCY_KEYS.length);
  const cleanOverride = normalizeVerbosityOverride(override);
  const mode: MasteryVerbosityMode =
    cleanOverride === 'auto' ? resolveMasteryVerbosity(avgScore) : cleanOverride;
  return { mode, avgScore, weakestKey, weakestScore };
}

export interface PreFlightMasteryUpdateInput {
  scores: {
    hookScrollStop: number;
    bridgeHandshake3to7s: number;
    causalSpineAndPacing: number;
    psychLeverageAndFunnelFit: number;
    spokenCraftAndAntiSlop: number;
    multimodalVisualSynergy: number;
    payoffLoopAndCta: number;
  };
  lintResult?: {
    tier1Hits?: string[];
    pacingStatus?: string;
  };
}

function computeCompetencyDelta(axisScore: number, blockedByHardFlag = false): number {
  if (blockedByHardFlag) return -4;
  if (axisScore >= 8) return 8;
  if (axisScore >= 7.5) return 6;
  if (axisScore >= 7) return 3;
  if (axisScore < 5) return -6;
  return 0;
}

/**
 * Deterministic pure updater mapping the 7 Pre-Flight Rubric axes onto the 6 competencies,
 * nudging upward on clean >=7.0/7.5/8.0 passes and softening gently on <5.0 regressions (clamped 0-100).
 */
export function updateSkillMasteryFromPreFlight(
  currentProfile: SkillMasteryProfile | null | undefined,
  preFlightVerdict: PreFlightMasteryUpdateInput
): SkillMasteryProfile {
  const cur = normalizeSkillMasteryProfile(currentProfile);
  const s = preFlightVerdict.scores;
  const hasTier1 = (preFlightVerdict.lintResult?.tier1Hits?.length ?? 0) > 0;
  const isOverflow = preFlightVerdict.lintResult?.pacingStatus === 'hard_overflow';
  const chainAvg = (Number(s.multimodalVisualSynergy || 5) + Number(s.payoffLoopAndCta || 5)) / 2;

  return {
    hook_craft: clampScore(cur.hook_craft + computeCompetencyDelta(s.hookScrollStop)),
    bridge_retention: clampScore(
      cur.bridge_retention + computeCompetencyDelta(s.bridgeHandshake3to7s)
    ),
    causal_storytelling: clampScore(
      cur.causal_storytelling + computeCompetencyDelta(s.causalSpineAndPacing, isOverflow)
    ),
    funnel_persuasion: clampScore(
      cur.funnel_persuasion + computeCompetencyDelta(s.psychLeverageAndFunnelFit)
    ),
    spoken_anti_slop: clampScore(
      cur.spoken_anti_slop + computeCompetencyDelta(s.spokenCraftAndAntiSlop, hasTier1)
    ),
    workflow_chaining: clampScore(cur.workflow_chaining + computeCompetencyDelta(chainAvg)),
  };
}

const VERBOSITY_PROMPT_SHORT: Readonly<Record<MasteryVerbosityMode, string>> = Object.freeze({
  novice_full: 'novice_full (2-3s micro-lesson + tool link)',
  developing_fading: 'developing_fading (1-2s leak + 1-line fix)',
  mastered_shorthand: 'mastered_shorthand (<=15w peer shorthand)',
});

export type MasteryTranslator = (key: string, params?: Record<string, string | number>) => string;

function translateOrFallback(
  t: MasteryTranslator | undefined,
  key: string,
  fallback: string,
  params?: Record<string, string | number>
): string {
  if (!t) return fallback;
  const translated = t(key, params);
  if (!translated || translated === key || translated === key.replace(/^settings:/, '')) {
    return fallback;
  }
  return translated;
}

export function getLocalizedCreatorArchetypeOptions(
  t?: MasteryTranslator
): CreatorArchetypeOption[] {
  return CREATOR_ARCHETYPE_OPTIONS.map((opt) => ({
    ...opt,
    label: translateOrFallback(t, `settings:mastery.archetypes.${opt.id}.label`, opt.label),
    shortLabel: translateOrFallback(
      t,
      `settings:mastery.archetypes.${opt.id}.shortLabel`,
      opt.shortLabel
    ),
    stageBadge: translateOrFallback(
      t,
      `settings:mastery.archetypes.${opt.id}.stageBadge`,
      opt.stageBadge
    ),
    description: translateOrFallback(
      t,
      `settings:mastery.archetypes.${opt.id}.description`,
      opt.description
    ),
  }));
}

export function getLocalizedWeeklyShootStyleOptions(
  t?: MasteryTranslator
): { id: WeeklyShootStyle; label: string; hint: string }[] {
  return WEEKLY_SHOOT_STYLE_OPTIONS.map((opt) => ({
    id: opt.id,
    label: translateOrFallback(t, `settings:mastery.weeklyShootStyles.${opt.id}.label`, opt.label),
    hint: translateOrFallback(t, `settings:mastery.weeklyShootStyles.${opt.id}.hint`, opt.hint),
  }));
}

export function getLocalizedSkillCompetencyLabel(
  key: SkillCompetencyKey,
  t?: MasteryTranslator
): string {
  return translateOrFallback(t, `settings:mastery.skills.${key}`, SKILL_COMPETENCY_LABELS[key]);
}

export function getVerbosityDisplayLabel(
  mode: MasteryVerbosityMode,
  t?: MasteryTranslator
): string {
  if (mode === 'mastered_shorthand') {
    return translateOrFallback(t, 'settings:mastery.verbosity.mastered_shorthand', 'Mastered · Shorthand');
  }
  if (mode === 'developing_fading') {
    return translateOrFallback(t, 'settings:mastery.verbosity.developing_fading', 'Developing · Fading');
  }
  return translateOrFallback(t, 'settings:mastery.verbosity.novice_full', 'Novice · Full');
}

/**
 * Renders a crisp, single compact directive strictly <= 220 chars summarizing active
 * creatorArchetype, dailyTimeWindowMin, verbosity tier, and up to 2 verifiedAudienceProofs.
 */
export function buildArchetypeAndMasteryPromptLine(rawDna: unknown): string {
  const settings = extractCreatorMasterySettings(rawDna);
  const arch =
    CREATOR_ARCHETYPE_OPTIONS.find((o) => o.id === settings.creatorArchetype) ??
    CREATOR_ARCHETYPE_OPTIONS[0];
  const verb = resolveEffectiveVerbosity(
    settings.skillMastery,
    settings.coachingVerbosityOverride
  );
  const shootTag = settings.weeklyShootStyle === 'daily_sprint' ? 'daily' : 'batch';

  const base = `[COACH_FIT] ${arch.shortLabel} (${settings.dailyTimeWindowMin}m/d ${shootTag}) | ${VERBOSITY_PROMPT_SHORT[verb.mode]}`;

  if (settings.verifiedAudienceProofs.length === 0) {
    return base.length <= MAX_ARCHETYPE_MASTERY_PROMPT_CHARS
      ? base
      : `${base.slice(0, MAX_ARCHETYPE_MASTERY_PROMPT_CHARS - 1)}…`;
  }

  const proofsPrefix = ' | Proofs: ';
  const remaining = MAX_ARCHETYPE_MASTERY_PROMPT_CHARS - base.length - proofsPrefix.length;
  if (remaining < 16) {
    return base.slice(0, MAX_ARCHETYPE_MASTERY_PROMPT_CHARS);
  }

  const topTwo = settings.verifiedAudienceProofs.slice(0, 2).join('; ');
  const clippedProofs =
    topTwo.length <= remaining ? topTwo : `${topTwo.slice(0, Math.max(1, remaining - 1)).trim()}…`;
  const combined = `${base}${proofsPrefix}${clippedProofs}`;
  return combined.length <= MAX_ARCHETYPE_MASTERY_PROMPT_CHARS
    ? combined
    : `${combined.slice(0, MAX_ARCHETYPE_MASTERY_PROMPT_CHARS - 1)}…`;
}
