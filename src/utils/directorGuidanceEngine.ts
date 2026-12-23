/**
 * Pure Proactive Director Guidance & Notification Engine (Phase 3).
 *
 * Zero-dependency, zero-LLM-call deterministic priority engine powering both
 * `Today's Plan` (`PersonalHelperPill`) and `Today's Studio HQ` (`CreativeDirectorCompass`).
 *
 * Reuses Sprint 2's exact archetype/mastery exports from `./creatorMasteryProfile.ts`.
 */

import {
  extractCreatorMasterySettings,
  resolveEffectiveVerbosity,
  type CreatorArchetypeId,
  type DailyTimeWindowMin,
  type MasteryVerbosityMode,
  type SkillMasteryProfile,
  type VerbosityOverrideMode,
} from './creatorMasteryProfile.ts';

export type {
  CreatorArchetypeId,
  DailyTimeWindowMin,
  MasteryVerbosityMode,
  SkillMasteryProfile,
  VerbosityOverrideMode,
};

export type DirectorTriggerId =
  | 'COLD_START_FIRST_WIN'
  | 'ANTI_BUSYWORK_UNFILMED'
  | 'SHOOT_OVERDUE_FIT'
  | 'RESULTS_LOOP_BROKEN'
  | 'MOMENTUM_FOLLOWUP'
  | 'DRAFT_OVER_EDIT_LOOP'
  | 'FRESH_TRACKED_OUTLIER'
  | 'PIPELINE_LOW_BUFFER'
  | 'FORMAT_FATIGUE_DRIFT'
  | 'WEEKLY_PLAN_RITUAL';

export type DirectorMoveTone = 'urgent' | 'momentum' | 'planning' | 'strategist';

export interface DirectorTriggerSpec {
  id: DirectorTriggerId;
  baseWeight: number;
  urgencyMultiplier: number;
  tone: DirectorMoveTone;
  categoryLabel: string;
  nagSensitive: boolean;
}

export const DIRECTOR_TRIGGER_SPECS: Readonly<Record<DirectorTriggerId, DirectorTriggerSpec>> =
  Object.freeze({
    COLD_START_FIRST_WIN: {
      id: 'COLD_START_FIRST_WIN',
      baseWeight: 98,
      urgencyMultiplier: 1.1,
      tone: 'planning',
      categoryLabel: 'First Win',
      nagSensitive: false,
    },
    ANTI_BUSYWORK_UNFILMED: {
      id: 'ANTI_BUSYWORK_UNFILMED',
      baseWeight: 95,
      urgencyMultiplier: 1.25,
      tone: 'urgent',
      categoryLabel: 'Anti-Busywork',
      nagSensitive: true,
    },
    SHOOT_OVERDUE_FIT: {
      id: 'SHOOT_OVERDUE_FIT',
      baseWeight: 90,
      urgencyMultiplier: 1.15,
      tone: 'urgent',
      categoryLabel: 'Due Today',
      nagSensitive: true,
    },
    RESULTS_LOOP_BROKEN: {
      id: 'RESULTS_LOOP_BROKEN',
      baseWeight: 88,
      urgencyMultiplier: 1.15,
      tone: 'planning',
      categoryLabel: '48h Results Check',
      nagSensitive: true,
    },
    MOMENTUM_FOLLOWUP: {
      id: 'MOMENTUM_FOLLOWUP',
      baseWeight: 86,
      urgencyMultiplier: 1.25,
      tone: 'momentum',
      categoryLabel: 'Momentum Window',
      nagSensitive: false,
    },
    DRAFT_OVER_EDIT_LOOP: {
      id: 'DRAFT_OVER_EDIT_LOOP',
      baseWeight: 84,
      urgencyMultiplier: 1.1,
      tone: 'urgent',
      categoryLabel: 'Stop Editing',
      nagSensitive: true,
    },
    FRESH_TRACKED_OUTLIER: {
      id: 'FRESH_TRACKED_OUTLIER',
      baseWeight: 82,
      urgencyMultiplier: 1.2,
      tone: 'momentum',
      categoryLabel: 'Breakout Outlier',
      nagSensitive: false,
    },
    PIPELINE_LOW_BUFFER: {
      id: 'PIPELINE_LOW_BUFFER',
      baseWeight: 80,
      urgencyMultiplier: 1.15,
      tone: 'urgent',
      categoryLabel: 'Low Buffer',
      nagSensitive: true,
    },
    FORMAT_FATIGUE_DRIFT: {
      id: 'FORMAT_FATIGUE_DRIFT',
      baseWeight: 76,
      urgencyMultiplier: 1.1,
      tone: 'strategist',
      categoryLabel: 'Format Rotation',
      nagSensitive: true,
    },
    WEEKLY_PLAN_RITUAL: {
      id: 'WEEKLY_PLAN_RITUAL',
      baseWeight: 72,
      urgencyMultiplier: 1.05,
      tone: 'planning',
      categoryLabel: 'Weekly Lock-In',
      nagSensitive: true,
    },
  });

export const DIRECTOR_RECENCY_HALF_LIFE_DAYS = 7;
export const DIRECTOR_DISMISS_DECAY_BASE = 0.45;
export const DIRECTOR_SILENCE_FLOOR = 30.0;
export const DIRECTOR_INACTIVITY_PAUSE_DAYS = 7;
export const DIRECTOR_DEFAULT_SNOOZE_MS = 24 * 60 * 60 * 1000;
export const DIRECTOR_MAX_SECONDARY_MOVES = 3;

export const DIRECTOR_NUDGE_STORAGE_KEY_PREFIX = 'ytm_director_nudge_state_v1';
export const DIRECTOR_TRACKED_OUTLIERS_STORAGE_KEY = 'ytm_director_tracked_outliers_v1';
export const DIRECTOR_TRACKED_OUTLIERS_EVENT = 'ytm:director-tracked-outliers-updated';

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export type DirectorMoveDestination =
  | { type: 'open_teleprompter'; scriptId: string; scriptTitle?: string }
  | { type: 'open_script'; scriptId: string; scriptTitle?: string }
  | { type: 'open_results'; scriptId?: string }
  | { type: 'remix_tracked_outlier'; shortcode: string; creatorHandle?: string; title?: string }
  | { type: 'open_calendar'; dateKey?: string }
  | { type: 'open_dna' }
  | { type: 'open_explore' }
  | { type: 'open_create'; topic?: string; scriptId?: string };

export interface DirectorGuidanceMove {
  id: DirectorTriggerId;
  categoryLabel: string;
  tone: DirectorMoveTone;
  title: string;
  whyThisWorks: string;
  verbosityMode: MasteryVerbosityMode;
  estimatedMinutes: number;
  ctaLabel: string;
  destination: DirectorMoveDestination;
  strategistSeedPrompt: string;
  baseWeight: number;
  urgencyMultiplier: number;
  recencyFactor: number;
  dismissFactor: number;
  priorityScore: number;
}

export interface DirectorMetricMismatchInsight {
  id: 'high_saves_low_views' | 'high_views_low_follows' | 'view_jail_seed_pool';
  categoryLabel: string;
  shortDiagnosis: string;
  strategistSeedPrompt: string;
}

export interface DirectorTriggerHistoryEntry {
  lastShownAtMs?: number | null;
  snoozedUntilMs?: number | null;
  consecutiveDismissals: number;
}

export type DirectorNudgeHistoryMap = Partial<Record<DirectorTriggerId, DirectorTriggerHistoryEntry>>;

export interface DirectorScriptSnapshotItem {
  id: string;
  title: string;
  productionStage?: 'idea' | 'scripted' | 'shot' | 'edited' | 'posted';
  targetDurationSeconds?: number;
  targetLength?: string;
  wordCount?: number;
  formatKey?: string;
  archived?: boolean;
  createdAt?: string;
  updatedAt?: string;
  lastPreFlightScore?: number;
  qualityAuditScore100?: number;
  editRevisionCount?: number;
  hasPerformanceLog?: boolean;
  postedAtMs?: number | null;
}

export interface DirectorCalendarTaskSnapshotItem {
  id: string;
  dateKey: string; // YYYY-MM-DD
  title: string;
  category: 'film' | 'edit' | 'script' | 'post' | 'task';
  completed: boolean;
  linkedScriptId?: string;
  estimatedMinutes?: number;
}

export interface DirectorLoggedPostSnapshotItem {
  id: string;
  title: string;
  sourceScriptId?: string;
  formatKey?: string;
  views?: number;
  likes?: number;
  saves?: number;
  shares?: number;
  followersGained?: number;
  retentionRatePercent?: number;
  loggedAtMs: number;
}

export interface DirectorTrackedOutlierSummary {
  shortcode: string;
  creatorHandle: string;
  title: string;
  outlierRatio: number;
  postedAtMs: number;
  remixed?: boolean;
  views?: number;
}

export interface DirectorWorkspaceSnapshot {
  nowMs?: number;
  todayDateKey?: string;
  hasCompletedDna: boolean;
  scripts: DirectorScriptSnapshotItem[];
  calendarTasks: DirectorCalendarTaskSnapshotItem[];
  loggedPosts: DirectorLoggedPostSnapshotItem[];
  trackedOutliers?: DirectorTrackedOutlierSummary[];
  creatorDna?: unknown;
  lastUserActivityAtMs?: number | null;
  history?: DirectorNudgeHistoryMap;
}

export interface DirectorGuidancePlan {
  primaryMove: DirectorGuidanceMove | null;
  secondaryMoves: DirectorGuidanceMove[];
  activeBadgeCount: number;
  rawActiveTriggerIds: DirectorTriggerId[];
  verbosityMode: MasteryVerbosityMode;
  creatorArchetype: CreatorArchetypeId;
  dailyTimeWindowMin: DailyTimeWindowMin;
  inactivityPaused: boolean;
  metricMismatchInsights: DirectorMetricMismatchInsight[];
}

interface CandidateDraft {
  id: DirectorTriggerId;
  title: string;
  whyNovice: string;
  whyDeveloping: string;
  whyMastered: string;
  estimatedMinutes: number;
  ctaLabel: string;
  destination: DirectorMoveDestination;
  strategistSeedPrompt: string;
}

function toLocalDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split('-').map((p) => Number(p));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return toLocalDateKey(Date.now() + deltaDays * MS_PER_DAY);
  }
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + deltaDays);
  return toLocalDateKey(dt.getTime());
}

function parseIsoMs(iso?: string | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

function estimateScriptSeconds(script: DirectorScriptSnapshotItem): number {
  if (typeof script.targetDurationSeconds === 'number' && script.targetDurationSeconds > 0) {
    return script.targetDurationSeconds;
  }
  if (script.targetLength) {
    const m = script.targetLength.match(/(\d+(?:\.\d+)?)\s*(s|sec|m|min)/i);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) {
        return m[2].toLowerCase().startsWith('m') ? Math.round(n * 60) : Math.round(n);
      }
    }
  }
  if (typeof script.wordCount === 'number' && script.wordCount > 0) {
    return Math.max(10, Math.round(script.wordCount / 2.5));
  }
  return 45;
}

function computeMedian(values: number[]): number {
  const clean = values.filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (clean.length === 0) return 0;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clipTitle(raw: string, maxLen = 42): string {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Untitled Script';
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1).trim()}…`;
}

function pickAdaptiveCopy(
  mode: MasteryVerbosityMode,
  copy: { novice: string; developing: string; mastered: string }
): string {
  if (mode === 'mastered_shorthand') return copy.mastered;
  if (mode === 'developing_fading') return copy.developing;
  return copy.novice;
}

export function computeRecencyFactor(
  lastShownAtMs: number | null | undefined,
  nowMs: number
): number {
  if (!lastShownAtMs || !Number.isFinite(lastShownAtMs)) return 1.0;
  const daysSinceShown = Math.max(0.05, (nowMs - lastShownAtMs) / MS_PER_DAY);
  const raw = 1 - Math.pow(0.5, daysSinceShown / DIRECTOR_RECENCY_HALF_LIFE_DAYS);
  return round2(clamp(raw, 0.15, 1.0));
}

export function computeDismissFactor(consecutiveDismissals: number | null | undefined): number {
  const count = Math.max(0, Math.floor(Number(consecutiveDismissals || 0)));
  return round2(Math.pow(DIRECTOR_DISMISS_DECAY_BASE, count));
}

export function diagnoseMetricMismatches(
  loggedPosts: DirectorLoggedPostSnapshotItem[],
  nowMs: number
): DirectorMetricMismatchInsight[] {
  const window30dMs = nowMs - 30 * MS_PER_DAY;
  const postsWithViews = (loggedPosts || [])
    .filter((p) => typeof p.views === 'number' && p.views > 0)
    .sort((a, b) => b.loggedAtMs - a.loggedAtMs);

  if (postsWithViews.length === 0) return [];

  const recent30d = postsWithViews.filter((p) => p.loggedAtMs >= window30dMs);
  const baselinePool = recent30d.length >= 2 ? recent30d : postsWithViews;
  const medianViews = computeMedian(baselinePool.map((p) => p.views || 0));
  const saveRates = baselinePool
    .filter((p) => typeof p.saves === 'number' && p.saves >= 0 && (p.views || 0) > 0)
    .map((p) => (p.saves || 0) / (p.views || 1));
  const medianSaveRate = computeMedian(saveRates);

  const insights: DirectorMetricMismatchInsight[] = [];

  // 1. High Saves + Low Views -> Private utility lacking scroll-stop tension
  const highSaveLowView = baselinePool.find((p) => {
    const views = p.views || 0;
    const saves = p.saves || 0;
    if (views <= 0 || saves < 10) return false;
    const saveRate = saves / views;
    const isHighSave = saveRate >= 0.04 || (medianSaveRate > 0 && saveRate >= medianSaveRate * 2.0);
    const isLowView = medianViews > 0 ? views <= medianViews * 0.75 : views < 1500;
    return isHighSave && isLowView;
  });

  if (highSaveLowView) {
    const savePct = Math.round(((highSaveLowView.saves || 0) / (highSaveLowView.views || 1)) * 1000) / 10;
    insights.push({
      id: 'high_saves_low_views',
      categoryLabel: 'Saves vs. Reach',
      shortDiagnosis: `High saves (${savePct}%) but low reach on "${clipTitle(highSaveLowView.title, 28)}" — strong utility, weak Frame-1 tension.`,
      strategistSeedPrompt: `Diagnose my metric mismatch on "${highSaveLowView.title}" (${highSaveLowView.views} views, ${highSaveLowView.saves} saves, ${savePct}% save rate vs ${Math.round(medianViews)} median views). The audience values the content enough to save it, so rewrite the first 3 seconds and Frame-1 tension to widen initial reach without losing authority.`,
    });
  }

  // 2. High Views + Near-Zero Follows -> Missing channel promise / series anchor
  const highViewLowFollow = baselinePool.find((p) => {
    const views = p.views || 0;
    const follows = p.followersGained;
    if (typeof follows !== 'number') return false;
    const isHighView = views >= Math.max(2000, medianViews * 2.0);
    const followRate = follows / views;
    return isHighView && followRate < 0.002;
  });

  if (highViewLowFollow) {
    insights.push({
      id: 'high_views_low_follows',
      categoryLabel: 'Reach vs. Follows',
      shortDiagnosis: `Strong reach (${(highViewLowFollow.views || 0).toLocaleString()} views) but near-zero follows on "${clipTitle(highViewLowFollow.title, 26)}" — missing channel promise.`,
      strategistSeedPrompt: `My Reel "${highViewLowFollow.title}" hit ${(highViewLowFollow.views || 0).toLocaleString()} views but only gained ${highViewLowFollow.followersGained ?? 0} followers. Help me add a sharp channel promise and Part-2 series bridge so high-reach viewers convert into followers.`,
    });
  }

  // 3. 5+ clips trapped in 200–500 view seed pool -> Packaging / 3-7s bridge bottleneck
  const recentTen = postsWithViews.slice(0, 10);
  const jailClips = recentTen.filter((p) => {
    const v = p.views || 0;
    return v >= 200 && v <= 500;
  });
  if (jailClips.length >= 5) {
    insights.push({
      id: 'view_jail_seed_pool',
      categoryLabel: 'Seed-Pool Ceiling',
      shortDiagnosis: `${jailClips.length} recent clips stalled at 200–500 views — Frame-1 packaging & 3–7s bridge bottleneck.`,
      strategistSeedPrompt: `${jailClips.length} of my recent Reels stalled between 200 and 500 views (${jailClips.slice(0, 3).map((c) => `"${c.title}" (${c.views})`).join(', ')}). Audit my seed-pool packaging, first-3-second visual contrast, and 3-7s bridge proof so my next Reel breaks out of the initial test batch.`,
    });
  }

  return insights;
}

export function computeDirectorGuidancePlan(
  snapshot: DirectorWorkspaceSnapshot
): DirectorGuidancePlan {
  const nowMs = snapshot.nowMs ?? Date.now();
  const todayDateKey = snapshot.todayDateKey || toLocalDateKey(nowMs);
  const tomorrowDateKey = addDaysToDateKey(todayDateKey, 1);
  const weekEndDateKey = addDaysToDateKey(todayDateKey, 6);

  const masterySettings = extractCreatorMasterySettings(snapshot.creatorDna);
  const verbosityInfo = resolveEffectiveVerbosity(
    masterySettings.skillMastery,
    masterySettings.coachingVerbosityOverride
  );
  const verbosityMode = verbosityInfo.mode;
  const dailyWindow = masterySettings.dailyTimeWindowMin;

  const activeScripts = (snapshot.scripts || []).filter((s) => !s.archived);
  const readyToFilmScripts = activeScripts.filter(
    (s) => s.productionStage === 'scripted'
  );
  const unfilmedDrafts = activeScripts.filter(
    (s) => !s.productionStage || s.productionStage === 'idea' || s.productionStage === 'scripted'
  );
  const shotOrBeyondScripts = activeScripts.filter(
    (s) =>
      s.productionStage === 'shot' ||
      s.productionStage === 'edited' ||
      s.productionStage === 'posted'
  );

  const loggedPosts = [...(snapshot.loggedPosts || [])].sort(
    (a, b) => b.loggedAtMs - a.loggedAtMs
  );
  const loggedScriptIds = new Set(
    loggedPosts
      .filter((p) => p.sourceScriptId && typeof p.views === 'number' && p.views > 0)
      .map((p) => p.sourceScriptId as string)
  );

  const candidates: CandidateDraft[] = [];

  // -------------------------------------------------------------------------
  // 1. COLD_START_FIRST_WIN (W: 98, U: 1.10)
  // -------------------------------------------------------------------------
  if (!snapshot.hasCompletedDna || activeScripts.length === 0) {
    const needsDna = !snapshot.hasCompletedDna;
    candidates.push({
      id: 'COLD_START_FIRST_WIN',
      title: needsDna
        ? 'Lock in your Creator DNA for sharper hooks'
        : 'Ship your first 30-second script blueprint',
      whyNovice: needsDna
        ? 'Setting your niche, audience, and daily time window lets YouTuMax tailor every hook and shot list to your actual camera setup. Once locked, VideoRadar and Adapt Script stop guessing and start matching your exact voice. Takes under 2 minutes.'
        : 'The fastest way to break blank-page friction is building one concrete 30-second script from a proven hook format. Open Create, adapt one short angle, and get your first rep on camera today.',
      whyDeveloping: needsDna
        ? 'Your Creator DNA is still blank, so hooks and VideoRadar matches default to generic angles. Fill your core niche + stage in 2 minutes to unlock tailored briefs.'
        : 'You have 0 active scripts in your pipeline. Build one tight 30-second blueprint in Create so you have a film-ready rep waiting.',
      whyMastered: needsDna
        ? 'DNA blank. Set niche and stage to calibrate hooks.'
        : 'Pipeline empty. Draft one 30s anchor script now.',
      estimatedMinutes: 2,
      ctaLabel: needsDna ? 'Complete Creator DNA →' : 'Create First Script →',
      destination: needsDna ? { type: 'open_dna' } : { type: 'open_create' },
      strategistSeedPrompt: needsDna
        ? 'Help me lock in my Creator DNA in 3 quick questions: my core niche, who I speak to, and my strongest real-world proof so every future script hits harder.'
        : 'Give me 3 concrete, low-friction 30-second talking-head video ideas tailored to my niche so I can script and film my first win today.',
    });
  }

  // -------------------------------------------------------------------------
  // 2. ANTI_BUSYWORK_UNFILMED (W: 95, U: 1.25)
  // -------------------------------------------------------------------------
  if (readyToFilmScripts.length >= 3) {
    let latestShootMs: number | null = null;
    for (const s of shotOrBeyondScripts) {
      const t = parseIsoMs(s.updatedAt) ?? parseIsoMs(s.createdAt);
      if (t !== null && (latestShootMs === null || t > latestShootMs)) {
        latestShootMs = t;
      }
    }
    let daysSinceLastShoot = 0;
    if (latestShootMs !== null) {
      daysSinceLastShoot = (nowMs - latestShootMs) / MS_PER_DAY;
    } else {
      let oldestReadyMs: number | null = null;
      for (const s of readyToFilmScripts) {
        const t = parseIsoMs(s.updatedAt) ?? parseIsoMs(s.createdAt);
        if (t !== null && (oldestReadyMs === null || t < oldestReadyMs)) {
          oldestReadyMs = t;
        }
      }
      daysSinceLastShoot = oldestReadyMs !== null ? (nowMs - oldestReadyMs) / MS_PER_DAY : 5;
    }

    if (daysSinceLastShoot >= 5) {
      const shortest = [...readyToFilmScripts].sort(
        (a, b) => estimateScriptSeconds(a) - estimateScriptSeconds(b)
      )[0];
      const estSec = estimateScriptSeconds(shortest);
      const shortTitle = clipTitle(shortest.title, 36);
      const daysRounded = Math.max(5, Math.floor(daysSinceLastShoot));

      candidates.push({
        id: 'ANTI_BUSYWORK_UNFILMED',
        title: `Film "${shortTitle}" (${estSec}s) — stop researching`,
        whyNovice: `You already have ${readyToFilmScripts.length} ready-to-film scripts sitting unshot for ${daysRounded}+ days. Drafting a 5th script feels productive but produces zero watch-time data; opening Teleprompter on your shortest ${estSec}s script gets a real rep recorded in 10 minutes.`,
        whyDeveloping: `${readyToFilmScripts.length} ready scripts have been sitting unfilmed for ${daysRounded}d. Skip more ideation—shoot your shortest ${estSec}s piece ("${shortTitle}") right now to restore shipping momentum.`,
        whyMastered: `${readyToFilmScripts.length} scripts idling ${daysRounded}d. Shoot shortest (${estSec}s) now.`,
        estimatedMinutes: Math.min(dailyWindow, 10),
        ctaLabel: 'Open Teleprompter →',
        destination: {
          type: 'open_teleprompter',
          scriptId: shortest.id,
          scriptTitle: shortest.title,
        },
        strategistSeedPrompt: `I have ${readyToFilmScripts.length} ready-to-film scripts sitting unshot for ${daysRounded} days, including my shortest script "${shortest.title}" (${estSec}s). Give me a zero-friction 10-minute filming game plan to shoot it today without overthinking lighting or retakes.`,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 3. SHOOT_OVERDUE_FIT (W: 90, U: 1.15)
  // -------------------------------------------------------------------------
  const dueFitTasks = (snapshot.calendarTasks || [])
    .filter((t) => {
      if (t.completed) return false;
      if (t.category !== 'film' && t.category !== 'script') return false;
      if (!t.dateKey || t.dateKey > todayDateKey) return false;
      const taskMin = t.estimatedMinutes ?? (t.category === 'film' ? 15 : 20);
      return taskMin <= dailyWindow;
    })
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  if (dueFitTasks.length > 0) {
    const task = dueFitTasks[0];
    const isOverdue = task.dateKey < todayDateKey;
    const taskMin = task.estimatedMinutes ?? (task.category === 'film' ? 15 : 20);
    const linked = task.linkedScriptId
      ? activeScripts.find((s) => s.id === task.linkedScriptId)
      : undefined;
    const destination: DirectorMoveDestination = linked
      ? task.category === 'film'
        ? { type: 'open_teleprompter', scriptId: linked.id, scriptTitle: linked.title }
        : { type: 'open_script', scriptId: linked.id, scriptTitle: linked.title }
      : { type: 'open_calendar', dateKey: task.dateKey };

    candidates.push({
      id: 'SHOOT_OVERDUE_FIT',
      title: `${isOverdue ? 'Clear overdue' : 'Finish today’s'} ${task.category}: "${clipTitle(task.title, 34)}"`,
      whyNovice: `This ${task.category} block fits inside your ${dailyWindow}-minute daily window (~${taskMin} min). Knocking out one committed calendar slot keeps your posting cadence steady so Instagram’s distribution sees consistent publishing signals.`,
      whyDeveloping: `Fits cleanly inside your ${dailyWindow}m daily cap (~${taskMin}m). Clear "${clipTitle(task.title, 30)}" now before it snowballs into tomorrow's queue.`,
      whyMastered: `Due ${task.category} (${taskMin}m <= ${dailyWindow}m cap). Clear it now.`,
      estimatedMinutes: taskMin,
      ctaLabel:
        destination.type === 'open_teleprompter'
          ? 'Open Teleprompter →'
          : destination.type === 'open_script'
            ? 'Open Script →'
            : 'Open Calendar →',
      destination,
      strategistSeedPrompt: `My calendar task "${task.title}" (${task.category}, scheduled for ${task.dateKey}) is ${isOverdue ? 'overdue' : 'due today'} and I have a ${dailyWindow}-minute window. Help me execute it in under ${taskMin} minutes cleanly.`,
    });
  }

  // -------------------------------------------------------------------------
  // 4. RESULTS_LOOP_BROKEN (W: 88, U: 1.15)
  // -------------------------------------------------------------------------
  const unloggedPosted = activeScripts.filter((s) => {
    if (s.productionStage !== 'posted') return false;
    if (s.hasPerformanceLog || loggedScriptIds.has(s.id)) return false;
    const postedMs = s.postedAtMs ?? parseIsoMs(s.updatedAt) ?? parseIsoMs(s.createdAt);
    if (postedMs === null) return false;
    return nowMs - postedMs >= 48 * MS_PER_HOUR;
  });

  if (unloggedPosted.length > 0) {
    const oldest = unloggedPosted[0];
    candidates.push({
      id: 'RESULTS_LOOP_BROKEN',
      title: `Log 48h results for "${clipTitle(oldest.title, 34)}"`,
      whyNovice: `${unloggedPosted.length} posted video${unloggedPosted.length > 1 ? 's' : ''} passed the 48-hour stabilization mark with zero logged metrics. Entering views, saves, and shares takes 45 seconds and lets Brain V2 calibrate which hooks actually convert for your audience next week.`,
      whyDeveloping: `${unloggedPosted.length} posted Reel${unloggedPosted.length > 1 ? 's' : ''} hit 48h+ without logged metrics. Drop in the numbers now so Brain V2 stops flying blind on next week's hooks.`,
      whyMastered: `${unloggedPosted.length} posted 48h+ unlogged. Log metrics to calibrate Brain.`,
      estimatedMinutes: 1,
      ctaLabel: 'Log 48h Results →',
      destination: { type: 'open_results', scriptId: oldest.id },
      strategistSeedPrompt: `I'm about to log 48-hour results for "${oldest.title}". Walk me through the exact 3 numbers that matter most (views vs median, saves, and shares/sends) so we can decide what to repeat or kill next.`,
    });
  }

  // -------------------------------------------------------------------------
  // 5. MOMENTUM_FOLLOWUP (W: 86, U: 1.25)
  // -------------------------------------------------------------------------
  if (loggedPosts.length > 0) {
    const recent48hPosts = loggedPosts.filter(
      (p) => nowMs - p.loggedAtMs >= 0 && nowMs - p.loggedAtMs <= 48 * MS_PER_HOUR
    );
    const baselinePosts = loggedPosts.filter((p) => (p.views || 0) > 0);
    const medianViews = computeMedian(baselinePosts.map((p) => p.views || 0));
    const sendsRates = baselinePosts
      .filter((p) => typeof p.shares === 'number' && (p.views || 0) > 0)
      .map((p) => (p.shares || 0) / (p.views || 1));
    const medianSendsRate = computeMedian(sendsRates);

    const breakout = recent48hPosts.find((p) => {
      const views = p.views || 0;
      const viewsBreakout =
        medianViews > 0 ? views >= medianViews * 3.0 : views >= 3000;
      const sendsRate =
        typeof p.shares === 'number' && views > 0 ? p.shares / views : 0;
      const sendsBreakout =
        medianSendsRate > 0 && sendsRate >= medianSendsRate * 2.0 && (p.shares || 0) >= 5;
      return viewsBreakout || sendsBreakout;
    });

    if (breakout) {
      const ratio =
        medianViews > 0 && breakout.views
          ? Math.round((breakout.views / medianViews) * 10) / 10
          : null;
      const ratioLabel = ratio && ratio >= 3 ? `${ratio}x median views` : '2x+ Sends/Reach';
      candidates.push({
        id: 'MOMENTUM_FOLLOWUP',
        title: `Film Part-2 sequel to "${clipTitle(breakout.title, 32)}"`,
        whyNovice: `Your recent post hit ${ratioLabel} inside the last 48 hours, which means the algorithm just mapped a receptive viewer pocket. Publishing a direct Part-2 follow-up within this 48h momentum window captures warm repeat viewers at a fraction of the usual effort.`,
        whyDeveloping: `"${clipTitle(breakout.title, 28)}" spiked (${ratioLabel}). Film a tight Part-2 answering the top follow-up objection while the 48h distribution wave is still warm.`,
        whyMastered: `Breakout (${ratioLabel}) in 48h window. Ship Part-2 now.`,
        estimatedMinutes: 10,
        ctaLabel: 'Draft Part-2 Sequel →',
        destination: {
          type: 'open_create',
          topic: `Part 2 follow-up to: ${breakout.title}`,
          scriptId: breakout.sourceScriptId,
        },
        strategistSeedPrompt: `My recent Reel "${breakout.title}" just broke out (${breakout.views ?? 0} views, ${ratioLabel}) inside the last 48 hours. Give me 3 sharp Part-2 sequel angles that ride this exact audience pocket without repeating the same video.`,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 6. DRAFT_OVER_EDIT_LOOP (W: 84, U: 1.10)
  // -------------------------------------------------------------------------
  const overEditedReady = unfilmedDrafts.find((s) => {
    const rev = s.editRevisionCount ?? 0;
    const score10 =
      typeof s.lastPreFlightScore === 'number'
        ? s.lastPreFlightScore
        : typeof s.qualityAuditScore100 === 'number'
          ? s.qualityAuditScore100 / 10
          : 0;
    return rev >= 4 && score10 >= 8.0;
  });

  if (overEditedReady) {
    const scoreDisplay =
      typeof overEditedReady.lastPreFlightScore === 'number'
        ? overEditedReady.lastPreFlightScore.toFixed(1)
        : ((overEditedReady.qualityAuditScore100 ?? 80) / 10).toFixed(1);
    candidates.push({
      id: 'DRAFT_OVER_EDIT_LOOP',
      title: `Stop editing "${clipTitle(overEditedReady.title, 32)}" — it’s Film-Ready`,
      whyNovice: `This draft has gone through ${overEditedReady.editRevisionCount} edit passes and already passed Pre-Flight at ${scoreDisplay}/10. Extra wordsmithing past 8.0 rarely lifts retention—delivery energy and camera pacing do. Open Teleprompter and film it now.`,
      whyDeveloping: `${overEditedReady.editRevisionCount} revisions and ${scoreDisplay}/10 Pre-Flight score—you hit diminishing returns. Lock the text and film it in Teleprompter.`,
      whyMastered: `${overEditedReady.editRevisionCount} edits at ${scoreDisplay}/10. Stop tweaking—shoot it.`,
      estimatedMinutes: 8,
      ctaLabel: 'Open Teleprompter →',
      destination: {
        type: 'open_teleprompter',
        scriptId: overEditedReady.id,
        scriptTitle: overEditedReady.title,
      },
      strategistSeedPrompt: `I've edited "${overEditedReady.title}" ${overEditedReady.editRevisionCount} times and it already scored ${scoreDisplay}/10 on Pre-Flight. Give me a 3-point vocal pacing and camera delivery cue sheet so I can film it in one take.`,
    });
  }

  // -------------------------------------------------------------------------
  // 7. FRESH_TRACKED_OUTLIER (W: 82, U: 1.20)
  // -------------------------------------------------------------------------
  const freshOutliers = (snapshot.trackedOutliers || [])
    .filter(
      (o) =>
        !o.remixed &&
        o.outlierRatio >= 4.0 &&
        nowMs - o.postedAtMs >= 0 &&
        nowMs - o.postedAtMs <= 48 * MS_PER_HOUR
    )
    .sort((a, b) => b.outlierRatio - a.outlierRatio);

  if (freshOutliers.length > 0) {
    const top = freshOutliers[0];
    const ratioTxt = `${Math.round(top.outlierRatio * 10) / 10}x`;
    candidates.push({
      id: 'FRESH_TRACKED_OUTLIER',
      title: `Remix @${top.creatorHandle}’s ${ratioTxt} breakout Reel`,
      whyNovice: `A creator on your Tracked watchlist just posted a ${ratioTxt} outlier within the last 48 hours ("${clipTitle(top.title, 34)}"). Adapting its proven hook structure into your own voice early lets you ride a validated format before everyone copies it.`,
      whyDeveloping: `@${top.creatorHandle} hit a ${ratioTxt} breakout under 48h ago. Open Tracked & Adapt Script to borrow the structural hook mechanics for your own topic.`,
      whyMastered: `@${top.creatorHandle} ${ratioTxt} outlier (<48h). Remix structure now.`,
      estimatedMinutes: 5,
      ctaLabel: 'Remix Outlier →',
      destination: {
        type: 'remix_tracked_outlier',
        shortcode: top.shortcode,
        creatorHandle: top.creatorHandle,
        title: top.title,
      },
      strategistSeedPrompt: `Tracked creator @${top.creatorHandle} just posted a ${ratioTxt} breakout Reel ("${top.title}"). Break down why this hook structure outperformed and pitch 2 original ways to adapt the pattern for my niche without copying.`,
    });
  }

  // -------------------------------------------------------------------------
  // 8. PIPELINE_LOW_BUFFER (W: 80, U: 1.15)
  // -------------------------------------------------------------------------
  const imminentPublishSlot = (snapshot.calendarTasks || []).find(
    (t) =>
      !t.completed &&
      (t.category === 'post' || t.category === 'film') &&
      t.dateKey >= todayDateKey &&
      t.dateKey <= tomorrowDateKey
  );

  if (readyToFilmScripts.length === 0 && imminentPublishSlot) {
    candidates.push({
      id: 'PIPELINE_LOW_BUFFER',
      title: 'Refill your 0-script buffer before tomorrow’s slot',
      whyNovice: `You have a scheduled ${imminentPublishSlot.category} slot within 48 hours ("${clipTitle(imminentPublishSlot.title, 30)}") and 0 film-ready scripts queued. Jump into VideoRadar, grab one high-fit outlier hook, and adapt a fast script in 5 minutes.`,
      whyDeveloping: `0 film-ready scripts left with "${clipTitle(imminentPublishSlot.title, 28)}" due within 48h. Pick 1 high-fit hook from Explore -> Feed right now.`,
      whyMastered: `0 scripts ready; publish slot <48h. Pull 1 hook.`,
      estimatedMinutes: 5,
      ctaLabel: 'Pick Hook in Explore →',
      destination: { type: 'open_explore' },
      strategistSeedPrompt: `I have 0 film-ready scripts and a scheduled publish slot within 48 hours ("${imminentPublishSlot.title}"). Give me 1 fast, high-retention 30-second talking-head concept I can script and shoot today.`,
    });
  }

  // -------------------------------------------------------------------------
  // 9. FORMAT_FATIGUE_DRIFT (W: 76, U: 1.10)
  // -------------------------------------------------------------------------
  if (loggedPosts.length >= 5) {
    const lastFive = loggedPosts.slice(0, 5);
    const firstFmt = (lastFive[0].formatKey || '').trim().toLowerCase();
    const allSameFormat =
      Boolean(firstFmt) &&
      lastFive.every((p) => (p.formatKey || '').trim().toLowerCase() === firstFmt);

    if (allSameFormat) {
      const medianViews = computeMedian(loggedPosts.map((p) => p.views || 0));
      const recent3AvgViews =
        lastFive.slice(0, 3).reduce((acc, p) => acc + (p.views || 0), 0) / 3;
      const viewsDipped = medianViews > 0 && recent3AvgViews <= medianViews * 0.8;

      const retentionValues = loggedPosts
        .map((p) => p.retentionRatePercent)
        .filter((v): v is number => typeof v === 'number' && v > 0);
      const medianRet = computeMedian(retentionValues);
      const recent3Ret = lastFive
        .slice(0, 3)
        .map((p) => p.retentionRatePercent)
        .filter((v): v is number => typeof v === 'number' && v > 0);
      const retDipped =
        medianRet > 0 &&
        recent3Ret.length >= 2 &&
        recent3Ret.reduce((a, b) => a + b, 0) / recent3Ret.length <= medianRet * 0.85;

      if (viewsDipped || retDipped) {
        const prettyFmt = firstFmt.replace(/_/g, ' ');
        candidates.push({
          id: 'FORMAT_FATIGUE_DRIFT',
          title: `Rotate out of "${prettyFmt}" — 5 in a row dipped`,
          whyNovice: `Your last 5 logged posts used the same "${prettyFmt}" format and recent performance dipped below your rolling median. Regular viewers tune out predictable visual openings—swapping your next Reel to a contrasting format resets attention.`,
          whyDeveloping: `5 consecutive "${prettyFmt}" posts with a measurable dip vs median. Switch format on your next piece to break viewer pattern-blindness.`,
          whyMastered: `5x "${prettyFmt}" fatigue dip. Rotate next format.`,
          estimatedMinutes: 5,
          ctaLabel: 'Explore Fresh Formats →',
          destination: { type: 'open_explore' },
          strategistSeedPrompt: `My last 5 Reels all used the "${prettyFmt}" format and my recent views/retention dipped below my rolling median. Suggest 2 contrasting short-form formats and opening visual hooks to reset audience attention this week.`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 10. WEEKLY_PLAN_RITUAL (W: 72, U: 1.05)
  // -------------------------------------------------------------------------
  const upcomingWeekTasks = (snapshot.calendarTasks || []).filter(
    (t) => !t.completed && t.dateKey >= todayDateKey && t.dateKey <= weekEndDateKey
  );

  if (upcomingWeekTasks.length < 2) {
    candidates.push({
      id: 'WEEKLY_PLAN_RITUAL',
      title: 'Lock in 2–3 filming slots for the next 7 days',
      whyNovice: `You have only ${upcomingWeekTasks.length} item${upcomingWeekTasks.length === 1 ? '' : 's'} booked across the next 7 days. Putting 2 realistic filming blocks on your Calendar prevents mid-week decision fatigue and protects your weekly output.`,
      whyDeveloping: `Only ${upcomingWeekTasks.length} slot${upcomingWeekTasks.length === 1 ? '' : 's'} scheduled for the next 7 days. Lock 2 concrete shoot/post dates on Calendar in 2 minutes.`,
      whyMastered: `<2 slots booked this week. Lock 7-day calendar now.`,
      estimatedMinutes: 2,
      ctaLabel: 'Lock Weekly Plan →',
      destination: { type: 'open_calendar', dateKey: todayDateKey },
      strategistSeedPrompt: `I only have ${upcomingWeekTasks.length} item scheduled across the next 7 days and my daily window is ${dailyWindow} minutes. Help me map a realistic 3-slot filming and posting schedule for this week.`,
    });
  }

  const rawActiveTriggerIds = candidates.map((c) => c.id);

  // -------------------------------------------------------------------------
  // Recency-Recovering Bandit Scoring, Inactivity Pause & Silence Floor
  // -------------------------------------------------------------------------
  const daysSinceActivity =
    snapshot.lastUserActivityAtMs && Number.isFinite(snapshot.lastUserActivityAtMs)
      ? Math.max(0, (nowMs - snapshot.lastUserActivityAtMs) / MS_PER_DAY)
      : 0;
  const inactivityPaused = daysSinceActivity >= DIRECTOR_INACTIVITY_PAUSE_DAYS;
  const historyMap = snapshot.history || {};

  const scored: DirectorGuidanceMove[] = [];

  for (const cand of candidates) {
    const spec = DIRECTOR_TRIGGER_SPECS[cand.id];
    const entry = historyMap[cand.id];

    // Hard snooze suppression
    if (entry?.snoozedUntilMs && nowMs < entry.snoozedUntilMs) {
      continue;
    }

    // Duolingo-style inactivity pause: suppress nagging nudges after >= 7 days away
    if (inactivityPaused && spec.nagSensitive) {
      continue;
    }

    const recencyFactor = computeRecencyFactor(entry?.lastShownAtMs, nowMs);
    const dismissFactor = computeDismissFactor(entry?.consecutiveDismissals);
    const priorityScore = round2(
      spec.baseWeight * spec.urgencyMultiplier * recencyFactor * dismissFactor
    );

    // Silence Floor: automatically hide fatigued / low-salience moves
    if (priorityScore < DIRECTOR_SILENCE_FLOOR) {
      continue;
    }

    scored.push({
      id: cand.id,
      categoryLabel: spec.categoryLabel,
      tone: spec.tone,
      title: cand.title,
      whyThisWorks: pickAdaptiveCopy(verbosityMode, {
        novice: cand.whyNovice,
        developing: cand.whyDeveloping,
        mastered: cand.whyMastered,
      }),
      verbosityMode,
      estimatedMinutes: cand.estimatedMinutes,
      ctaLabel: cand.ctaLabel,
      destination: cand.destination,
      strategistSeedPrompt: cand.strategistSeedPrompt,
      baseWeight: spec.baseWeight,
      urgencyMultiplier: spec.urgencyMultiplier,
      recencyFactor,
      dismissFactor,
      priorityScore,
    });
  }

  scored.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    return b.baseWeight - a.baseWeight;
  });

  const primaryMove = scored[0] ?? null;
  const secondaryMoves = scored.slice(1, 1 + DIRECTOR_MAX_SECONDARY_MOVES);
  const activeBadgeCount = (primaryMove ? 1 : 0) + secondaryMoves.length;
  const metricMismatchInsights = diagnoseMetricMismatches(loggedPosts, nowMs);

  return {
    primaryMove,
    secondaryMoves,
    activeBadgeCount,
    rawActiveTriggerIds,
    verbosityMode,
    creatorArchetype: masterySettings.creatorArchetype,
    dailyTimeWindowMin: dailyWindow,
    inactivityPaused,
    metricMismatchInsights,
  };
}

// ============================================================================
// Pure History Reducers & Lightweight localStorage Persistence
// ============================================================================

export function recordDirectorMoveShown(
  state: DirectorNudgeHistoryMap,
  triggerId: DirectorTriggerId,
  nowMs = Date.now()
): DirectorNudgeHistoryMap {
  const prev = state[triggerId];
  return {
    ...state,
    [triggerId]: {
      lastShownAtMs: nowMs,
      snoozedUntilMs: prev?.snoozedUntilMs ?? null,
      consecutiveDismissals: prev?.consecutiveDismissals ?? 0,
    },
  };
}

export function snoozeDirectorMove(
  state: DirectorNudgeHistoryMap,
  triggerId: DirectorTriggerId,
  durationMs = DIRECTOR_DEFAULT_SNOOZE_MS,
  nowMs = Date.now()
): DirectorNudgeHistoryMap {
  const prev = state[triggerId];
  return {
    ...state,
    [triggerId]: {
      lastShownAtMs: null,
      snoozedUntilMs: nowMs + Math.max(60_000, durationMs),
      consecutiveDismissals: prev?.consecutiveDismissals ?? 0,
    },
  };
}

export function dismissDirectorMove(
  state: DirectorNudgeHistoryMap,
  triggerId: DirectorTriggerId,
  nowMs = Date.now()
): DirectorNudgeHistoryMap {
  const prev = state[triggerId];
  return {
    ...state,
    [triggerId]: {
      lastShownAtMs: nowMs,
      snoozedUntilMs: prev?.snoozedUntilMs ?? null,
      consecutiveDismissals: (prev?.consecutiveDismissals ?? 0) + 1,
    },
  };
}

/**
 * Auto-clears snoozes/dismissals for triggers that are no longer active in live
 * workspace telemetry (e.g. script was shot or 48h results were logged), so if
 * the trigger legitimately recurs weeks later it starts with clean salience.
 */
export function clearResolvedTriggers(
  state: DirectorNudgeHistoryMap,
  rawActiveTriggerIds: readonly DirectorTriggerId[]
): { nextState: DirectorNudgeHistoryMap; changed: boolean } {
  const activeSet = new Set<string>(rawActiveTriggerIds);
  const nextState: DirectorNudgeHistoryMap = {};
  let changed = false;

  for (const [key, entry] of Object.entries(state)) {
    if (!entry) continue;
    if (activeSet.has(key)) {
      nextState[key as DirectorTriggerId] = entry;
    } else {
      changed = true;
    }
  }

  return { nextState: changed ? nextState : state, changed };
}

function buildNudgeStorageKey(profileKey?: string | null): string {
  const safe = String(profileKey || 'default').trim() || 'default';
  return `${DIRECTOR_NUDGE_STORAGE_KEY_PREFIX}:${safe}`;
}

export function loadDirectorGuidanceState(profileKey?: string | null): DirectorNudgeHistoryMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(buildNudgeStorageKey(profileKey));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: DirectorNudgeHistoryMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!(k in DIRECTOR_TRIGGER_SPECS) || !v || typeof v !== 'object') continue;
      const rec = v as Record<string, unknown>;
      clean[k as DirectorTriggerId] = {
        lastShownAtMs: typeof rec.lastShownAtMs === 'number' ? rec.lastShownAtMs : null,
        snoozedUntilMs: typeof rec.snoozedUntilMs === 'number' ? rec.snoozedUntilMs : null,
        consecutiveDismissals:
          typeof rec.consecutiveDismissals === 'number' && Number.isFinite(rec.consecutiveDismissals)
            ? Math.max(0, Math.floor(rec.consecutiveDismissals))
            : 0,
      };
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveDirectorGuidanceState(
  profileKey: string | null | undefined,
  state: DirectorNudgeHistoryMap
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(buildNudgeStorageKey(profileKey), JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedTrackedOutliers(): DirectorTrackedOutlierSummary[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DIRECTOR_TRACKED_OUTLIERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DirectorTrackedOutlierSummary =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as DirectorTrackedOutlierSummary).shortcode === 'string' &&
        typeof (item as DirectorTrackedOutlierSummary).creatorHandle === 'string' &&
        typeof (item as DirectorTrackedOutlierSummary).outlierRatio === 'number' &&
        typeof (item as DirectorTrackedOutlierSummary).postedAtMs === 'number'
    );
  } catch {
    return [];
  }
}

export function saveCachedTrackedOutliers(outliers: DirectorTrackedOutlierSummary[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = (outliers || []).slice(0, 20);
    window.localStorage.setItem(DIRECTOR_TRACKED_OUTLIERS_STORAGE_KEY, JSON.stringify(trimmed));
    window.dispatchEvent(new CustomEvent(DIRECTOR_TRACKED_OUTLIERS_EVENT));
  } catch {
    // ignore storage quota errors
  }
}
