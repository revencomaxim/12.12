import type {
  FocusSprintRecord,
  IdeaNote,
  PerformanceOutcome,
  ProductionSettings,
  ProductionStage,
  ResumeActivityRecord,
  ScriptBlueprint,
  ScriptLearningInsight,
} from '../types/script';
import type { CarouselDeck } from './carouselUtils';
import { countSpokenWords } from './scriptUtils.ts';
import { getDueReminderNotes, getNotePriority } from './notesUtils.ts';

export interface ProductionStageMeta {
  id: ProductionStage;
  label: string;
  shortLabel: string;
  hint: string;
}

export const PRODUCTION_STAGES: readonly ProductionStageMeta[] = [
  { id: 'idea', label: 'Idea', shortLabel: 'Idea', hint: 'Rough concept or outline' },
  { id: 'scripted', label: 'Ready to Film', shortLabel: 'Ready to Film', hint: 'Ready to batch-film' },
  { id: 'shot', label: 'Shot', shortLabel: 'Shot', hint: 'Footage captured — edit next' },
  { id: 'edited', label: 'Edited', shortLabel: 'Edited', hint: 'Graded in Resolve — ready to post' },
  { id: 'posted', label: 'Posted', shortLabel: 'Posted', hint: 'Published live' },
];

export const VALID_PRODUCTION_STAGES: readonly ProductionStage[] = [
  'idea',
  'scripted',
  'shot',
  'edited',
  'posted',
];

export function isValidProductionStage(val: unknown): val is ProductionStage {
  return typeof val === 'string' && (VALID_PRODUCTION_STAGES as readonly string[]).includes(val);
}

export function getScriptStage(script: ScriptBlueprint): ProductionStage {
  if (isValidProductionStage(script.productionStage)) {
    return script.productionStage;
  }
  if (script.performanceLog) {
    return 'posted';
  }
  const words = countSpokenWords(script.timeline || []);
  return words >= 20 ? 'scripted' : 'idea';
}

export function getCarouselStage(deck: CarouselDeck): ProductionStage {
  if (isValidProductionStage(deck.productionStage)) {
    return deck.productionStage;
  }
  const hasRealSlides = (deck.slides || []).some(
    (s) =>
      s.headline.trim().length > 0 &&
      !s.headline.includes('Your Scroll-Stopping Cover Headline') &&
      !s.headline.includes('Your Scroll-Stopping Visual Post') &&
      !s.headline.includes('Save This Before Your Next Shoot') &&
      !s.headline.includes('Save This For Later') &&
      !s.headline.startsWith('Key Takeaway 0')
  );
  return hasRealSlides ? 'scripted' : 'idea';
}

export function isCarouselInPipeline(
  deck: { productionStage?: string | null } | null | undefined
): boolean {
  if (!deck) return false;
  return (
    deck.productionStage === 'scripted' ||
    deck.productionStage === 'shot' ||
    deck.productionStage === 'edited' ||
    deck.productionStage === 'posted'
  );
}

export function getNextProductionStage(current: ProductionStage): ProductionStage | null {
  const idx = VALID_PRODUCTION_STAGES.indexOf(current);
  if (idx < 0 || idx >= VALID_PRODUCTION_STAGES.length - 1) return null;
  return VALID_PRODUCTION_STAGES[idx + 1];
}

export function getStageMeta(stage: ProductionStage): ProductionStageMeta {
  return PRODUCTION_STAGES.find((s) => s.id === stage) ?? PRODUCTION_STAGES[0];
}

export interface TodaysFocusSelection {
  focusNote: { note: IdeaNote; isDue: boolean } | null;
  nextScriptToFilm: { script: ScriptBlueprint; stage: ProductionStage; reason: string } | null;
  resumeTarget: ResumeActivityRecord | null;
}

/**
 * Deterministically picks the 3 calm anti-overwhelm actions for Today's Focus bar:
 * 1) Single highest-priority due or active note
 * 2) Single script closest to filming (Scripted first -> Idea -> Shot)
 * 3) Last active workspace item to resume instantly
 */
export function pickTodaysFocus(params: {
  notes: IdeaNote[];
  scripts: ScriptBlueprint[];
  lastActivity: ResumeActivityRecord | null;
  nowMs?: number;
}): TodaysFocusSelection {
  const nowMs = params.nowMs ?? Date.now();

  // 1. Pick 1 note: overdue reminder first, else important note, else pinned active note, else normal, else any active
  const dueNotes = getDueReminderNotes(params.notes, nowMs);
  let focusNote: TodaysFocusSelection['focusNote'] = null;
  if (dueNotes.length > 0) {
    focusNote = { note: dueNotes[0], isDue: true };
  } else {
    const activeNotes = params.notes.filter((n) => n.status !== 'implemented');
    const importantNote = activeNotes.find((n) => getNotePriority(n) === 'important');
    const pinned = activeNotes.find((n) => n.pinned && getNotePriority(n) !== 'low');
    const normalNote = activeNotes.find((n) => getNotePriority(n) === 'normal');
    const chosen = importantNote ?? pinned ?? normalNote ?? activeNotes[0] ?? null;
    if (chosen) {
      focusNote = { note: chosen, isDue: false };
    }
  }

  // 2. Pick 1 active (non-archived) script closest to filming: prioritize 'scripted', then 'idea', then 'shot'
  const activeScripts = params.scripts.filter((s) => !s.archived);
  let nextScriptToFilm: TodaysFocusSelection['nextScriptToFilm'] = null;
  const stagePriority: Array<{ stage: ProductionStage; reason: string }> = [
    { stage: 'scripted', reason: 'Ready to film today' },
    { stage: 'idea', reason: 'Finish draft to shoot' },
    { stage: 'shot', reason: 'Shot — ready to edit' },
    { stage: 'edited', reason: 'Edited — ready to post' },
  ];

  for (const { stage, reason } of stagePriority) {
    const candidates = activeScripts
      .filter((s) => getScriptStage(s) === stage)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (candidates.length > 0) {
      nextScriptToFilm = { script: candidates[0], stage, reason };
      break;
    }
  }

  if (!nextScriptToFilm && activeScripts.length > 0) {
    const latest = [...activeScripts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    nextScriptToFilm = {
      script: latest,
      stage: getScriptStage(latest),
      reason: 'Latest blueprint',
    };
  }

  return {
    focusNote,
    nextScriptToFilm,
    resumeTarget: params.lastActivity,
  };
}

export interface BrollChecklistItem {
  id: string;
  label: string;
  beatLabel?: string;
}

export type FilmingShotStatus = 'todo' | 'done' | 'retake';

export function normalizeFilmingChecklistMap(raw: unknown): Record<string, FilmingShotStatus> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, FilmingShotStatus> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key) continue;
    if (value === true || value === 'done') {
      result[key] = 'done';
    } else if (value === 'retake') {
      result[key] = 'retake';
    } else if (value === false || value === 'todo') {
      result[key] = 'todo';
    }
  }
  return result;
}

/**
 * Extracts a clean, deduplicated shoot-day B-Roll & shot checklist from studioSetup.bRollNeeded
 * and each beat's visualCue so the creator can tap shots off on set in Filming Mode.
 */
export function stripShotListMarker(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/^(?:[-•*+]\s+|\(\d+\)\s+|\d+[.)]\s+)/, '')
    .trim();
}

export function extractBrollChecklist(script: ScriptBlueprint): BrollChecklistItem[] {
  const items: BrollChecklistItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw: string, idPrefix: string, beatLabel?: string) => {
    const cleaned = stripShotListMarker(raw);
    if (!cleaned || cleaned.length < 4) return;
    const key = cleaned.toLowerCase().slice(0, 72);
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      id: `${idPrefix}-${items.length + 1}`,
      label: cleaned,
      ...(beatLabel ? { beatLabel } : {}),
    });
  };

  const brollRaw = script.studioSetup?.bRollNeeded || '';
  if (brollRaw.trim()) {
    const lineChunks = brollRaw
      .split(/\n+|;+|\s+(?=(?:\d+[.)]\s+|[-•*+]\s+))/)
      .map((part) => part.trim())
      .filter(Boolean);

    const rawSentenceChunks: string[] = [];
    for (const line of lineChunks) {
      const subParts = line
        .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
        .map((p) => p.trim())
        .filter(Boolean);
      for (const part of subParts) {
        const cleanedPart = stripShotListMarker(part);
        const wordCount = cleanedPart.split(/\s+/).filter(Boolean).length;
        const isOrphanContinuation =
          wordCount < 4 ||
          cleanedPart.length < 22 ||
          /^(?:after|before|then|also|plus|and|or|with|without)\b/i.test(cleanedPart);

        if (isOrphanContinuation && rawSentenceChunks.length > 0) {
          rawSentenceChunks[rawSentenceChunks.length - 1] =
            `${rawSentenceChunks[rawSentenceChunks.length - 1]} ${part}`.trim();
        } else {
          rawSentenceChunks.push(part);
        }
      }
    }

    for (const chunk of rawSentenceChunks) {
      pushUnique(chunk, 'setup', 'Shot List');
    }
  }

  for (const beat of script.timeline || []) {
    if (beat.visualCue && beat.visualCue.trim()) {
      pushUnique(beat.visualCue, `beat-${beat.id}`, `${beat.timeSegment} · ${beat.section}`);
    }
  }

  return items;
}

/**
 * Parses a beat time segment like "0:06 – 0:16" into seconds (fallback 6s) for teleprompter pacing.
 */
export function parseBeatDurationSeconds(timeSegment: string): number {
  const matches = timeSegment.match(/(\d+):(\d{2})/g);
  if (!matches || matches.length < 2) return 6;
  const toSec = (mmss: string) => {
    const [m, s] = mmss.split(':').map(Number);
    return (Number.isFinite(m) ? m : 0) * 60 + (Number.isFinite(s) ? s : 0);
  };
  const diff = toSec(matches[1]) - toSec(matches[0]);
  return diff >= 2 && diff <= 120 ? diff : 6;
}

/**
 * Converts a finished Reel ScriptBlueprint into a ready-to-generate payload for /api/carousels/generate.
 */
export function buildScriptToCarouselPayload(
  script: ScriptBlueprint,
  options?: { slideCount?: number }
): {
  title: string;
  coverHook: string;
  storyToLessonArc: string;
  visualConcept: string;
  saveTrigger: string;
  formatLabel: string;
  slideCount: number;
} {
  const firstBeat = script.timeline[0];
  const coverHook =
    firstBeat?.onScreenText?.trim() ||
    script.title.trim() ||
    'Content Breakdown';

  const beatSummary = script.timeline
    .map((b, i) => `Beat ${i + 1} (${b.section}): ${b.spokenScript.trim()}`)
    .filter((line) => line.length > 14)
    .join(' | ')
    .slice(0, 1200);

  const requestedSlides =
    typeof options?.slideCount === 'number' && Number.isFinite(options.slideCount)
      ? Math.max(3, Math.min(15, Math.round(options.slideCount)))
      : 7;

  return {
    title: script.title.trim() || 'Repurposed Reel Breakdown',
    coverHook,
    storyToLessonArc: `Repurposed from Day ${script.dayNumber} Reel ("${script.subtitle || script.title}"). Goal: ${script.goal || 'Deliver actionable creator lesson'}. Flow: ${beatSummary}`,
    visualConcept:
      script.studioSetup?.bRollNeeded?.trim() ||
      script.timeline.map((b) => b.visualCue).filter(Boolean).slice(0, 4).join('; ') ||
      '4:5 visual frame grabs & before/after stills for this carousel',
    saveTrigger: 'Bookmark this step-by-step checklist to revisit later',
    formatLabel: 'Repurposed from Reel Script',
    slideCount: requestedSlides,
  };
}

/**
 * Converts a CarouselDeck into a ready-to-generate payload for /api/scripts/generate.
 */
export function buildCarouselToScriptPayload(deck: CarouselDeck): {
  topic: string;
  subtitle: string;
  contrarianAngle: string;
  visualHookConcept: string;
  secretSauceTwist: string;
  personalNotes: string;
  category: string;
  targetDurationSeconds: number;
} {
  const cover = deck.slides[0];
  const lastContent = deck.slides[Math.max(0, deck.slides.length - 2)];
  const slideNotes = deck.slides
    .map(
      (s) =>
        `Slide ${s.slideNumber} (${s.role}): ${s.headline}${s.bodyCopy ? ` — ${s.bodyCopy}` : ''}${
          s.visualDirection ? ` [Visual: ${s.visualDirection}]` : ''
        }`
    )
    .join('\n')
    .slice(0, 1800);

  return {
    topic: deck.title.trim() || cover?.headline || 'Repurposed Carousel Reel',
    subtitle: deck.subtitle.trim() || `Reel Version of ${deck.slides.length}-Slide Carousel`,
    contrarianAngle: cover?.headline || deck.title,
    visualHookConcept:
      cover?.visualDirection ||
      'Split-screen before/after hero frame adapted from Slide 1 of the carousel',
    secretSauceTwist:
      lastContent?.bodyCopy || lastContent?.headline || 'Include the final actionable unlock from the carousel',
    personalNotes: `Repurposed from Instagram Carousel "${deck.title}" (${deck.formatLabel}):\n${slideNotes}`,
    category: deck.formatLabel || 'Repurposed Carousel',
    targetDurationSeconds: 40,
  };
}

export interface WeeklyConsistencyStats {
  weekStreak: number;
  sprintsThisWeek: number;
  totalSprints: number;
  scriptsProgressedThisWeek: number;
  postedScriptsCount: number;
  bangerCount: number;
}

/**
 * Returns ISO week start key (Monday 00:00 UTC) for deterministic week-bucket streak math.
 */
export function getUtcWeekKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const utcDay = d.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + diffToMonday));
  return monday.toISOString().slice(0, 10);
}

/**
 * Computes weekly consistency streak & dopamine stats from completed Focus Sprints and script progress.
 */
export function computeWeeklyConsistencyStats(
  scripts: ScriptBlueprint[],
  sprints: FocusSprintRecord[],
  nowMs: number = Date.now()
): WeeklyConsistencyStats {
  const currentWeekKey = getUtcWeekKey(nowMs);
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const activeWeeks = new Set<string>();

  let sprintsThisWeek = 0;
  for (const sp of sprints) {
    const ts = Date.parse(sp.completedAt);
    if (!Number.isFinite(ts)) continue;
    const wk = getUtcWeekKey(ts);
    activeWeeks.add(wk);
    if (wk === currentWeekKey) sprintsThisWeek += 1;
  }

  let scriptsProgressedThisWeek = 0;
  let postedScriptsCount = 0;
  let bangerCount = 0;

  for (const sc of scripts) {
    const stage = getScriptStage(sc);
    if (stage === 'posted') postedScriptsCount += 1;
    if (sc.performanceLog?.outcome === 'banger') bangerCount += 1;

    // Count non-starter scripts or scripts that were actively moved beyond starter draft
    if (sc.id === 'starter-day-31' && stage === 'scripted' && !sc.performanceLog) {
      continue;
    }
    const ts = Date.parse(sc.performanceLog?.loggedAt || sc.updatedAt);
    if (!Number.isFinite(ts)) continue;
    const wk = getUtcWeekKey(ts);
    activeWeeks.add(wk);
    if (wk === currentWeekKey) scriptsProgressedThisWeek += 1;
  }

  // Count consecutive weeks ending at current week (or previous week if current week just started)
  let weekStreak = 0;
  let cursorMs = nowMs;
  if (!activeWeeks.has(getUtcWeekKey(cursorMs))) {
    cursorMs -= weekMs;
  }
  while (activeWeeks.has(getUtcWeekKey(cursorMs)) && weekStreak < 104) {
    weekStreak += 1;
    cursorMs -= weekMs;
  }

  return {
    weekStreak,
    sprintsThisWeek,
    totalSprints: sprints.length,
    scriptsProgressedThisWeek,
    postedScriptsCount,
    bangerCount,
  };
}

export interface PerformanceInsightsSummary {
  promptDigest: string;
  bangerCount: number;
  flopCount: number;
  totalLogged: number;
  activeLearningsCount: number;
}

export function formatCompactMetric(n?: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

function safePositiveInt(n: number | undefined): number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function rankScriptsByFollowerGrowth(scripts: ScriptBlueprint[]): ScriptBlueprint[] {
  return [...scripts].sort((a, b) => {
    const followersDiff =
      safePositiveInt(b.performanceLog?.followersGained) -
      safePositiveInt(a.performanceLog?.followersGained);
    if (followersDiff !== 0) return followersDiff;

    const savesDiff =
      safePositiveInt(b.performanceLog?.saves) - safePositiveInt(a.performanceLog?.saves);
    if (savesDiff !== 0) return savesDiff;

    const viewsDiff =
      safePositiveInt(b.performanceLog?.views) - safePositiveInt(a.performanceLog?.views);
    if (viewsDiff !== 0) return viewsDiff;

    return (b.performanceLog?.loggedAt || b.updatedAt || '').localeCompare(
      a.performanceLog?.loggedAt || a.updatedAt || ''
    );
  });
}

/**
 * Checks whether at least one numeric post-publish metric (> 0) was provided.
 * Required before classifying a script as a Winner/Banger or injecting its rules into active AI Memory.
 */
export function hasVerifiedPerformanceMetrics(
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
  return (
    safePositiveInt(metrics.views) > 0 ||
    safePositiveInt(metrics.likes) > 0 ||
    safePositiveInt(metrics.comments) > 0 ||
    safePositiveInt(metrics.saves) > 0 ||
    safePositiveInt(metrics.shares) > 0 ||
    safePositiveInt(metrics.followersGained) > 0
  );
}

export function rankLearningsByFollowerGrowth(
  learnings: ScriptLearningInsight[]
): ScriptLearningInsight[] {
  const outcomeRank = (outcome: PerformanceOutcome): number =>
    outcome === 'banger' ? 0 : outcome === 'solid' ? 1 : outcome === 'flop' ? 2 : 3;

  return [...learnings].sort((a, b) => {
    const followersDiff = safePositiveInt(b.followersGained) - safePositiveInt(a.followersGained);
    if (followersDiff !== 0) return followersDiff;

    const outcomeDiff = outcomeRank(a.outcome) - outcomeRank(b.outcome);
    if (outcomeDiff !== 0) return outcomeDiff;

    const savesDiff = safePositiveInt(b.saves) - safePositiveInt(a.saves);
    if (savesDiff !== 0) return savesDiff;

    const viewsDiff = safePositiveInt(b.views) - safePositiveInt(a.views);
    if (viewsDiff !== 0) return viewsDiff;

    return (b.analyzedAt || '').localeCompare(a.analyzedAt || '');
  });
}

/**
 * Builds a tight, token-efficient (<= 1100 chars) digest of the creator's AI-analyzed
 * script learnings plus logged Bangers/Flops — ranked by followers gained FIRST so Brainstorm,
 * Script Studio, Hooks, and AI Director treat the highest follower-generating videos as their
 * primary reference point while keeping the exact 6-beat script structure.
 * Strictly excludes 'untested' pre-publish checks and any winner/banger missing real numeric metrics (> 0).
 */
export function buildPerformanceInsightsForAI(
  scripts: ScriptBlueprint[],
  scriptLearnings: ScriptLearningInsight[] = []
): PerformanceInsightsSummary {
  const logged = scripts
    .filter((s) => {
      const log = s.performanceLog;
      if (!log || !log.outcome || log.outcome === 'untested') return false;
      if (
        (log.outcome === 'banger' || log.outcome === 'solid') &&
        !hasVerifiedPerformanceMetrics(log)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) =>
      (b.performanceLog?.loggedAt || '').localeCompare(a.performanceLog?.loggedAt || '')
    );

  const activeLearnings = rankLearningsByFollowerGrowth(
    (scriptLearnings || []).filter((item) => {
      if (!item || item.activeForAI === false || item.outcome === 'untested') return false;
      if (
        (item.outcome === 'banger' || item.outcome === 'solid') &&
        !hasVerifiedPerformanceMetrics(item)
      ) {
        return false;
      }
      return true;
    })
  );

  const bangers = rankScriptsByFollowerGrowth(
    logged.filter((s) => s.performanceLog?.outcome === 'banger')
  );
  const solids = rankScriptsByFollowerGrowth(
    logged.filter((s) => s.performanceLog?.outcome === 'solid')
  );
  const flops = logged.filter((s) => s.performanceLog?.outcome === 'flop');

  const learningBangers = activeLearnings.filter((l) => l.outcome === 'banger');
  const learningFlops = activeLearnings.filter((l) => l.outcome === 'flop');

  if (logged.length === 0 && activeLearnings.length === 0) {
    return {
      promptDigest: '',
      bangerCount: 0,
      flopCount: 0,
      totalLogged: 0,
      activeLearningsCount: 0,
    };
  }

  const lines: string[] = [];
  const hasFollowerWinners =
    bangers.some((s) => safePositiveInt(s.performanceLog?.followersGained) > 0) ||
    activeLearnings.some((l) => safePositiveInt(l.followersGained) > 0);

  if (hasFollowerWinners) {
    lines.push(
      'FOLLOWER-GROWTH PRIORITY: Use the highest follower-gaining Bangers below as the #1 reference point for hook, value angle, and authority framing.'
    );
  }

  if (activeLearnings.length > 0) {
    const topRules: string[] = [];
    const topWorked: string[] = [];
    const topFailed: string[] = [];
    const seen = new Set<string>();

    const pushUnique = (target: string[], raw: string, maxLen: number, cap: number) => {
      if (target.length >= cap) return;
      const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, maxLen);
      if (!cleaned) return;
      const key = cleaned.toLowerCase().slice(0, 48);
      if (seen.has(key)) return;
      seen.add(key);
      target.push(cleaned);
    };

    for (const learning of activeLearnings.slice(0, 6)) {
      const followerTag = formatCompactMetric(learning.followersGained);
      for (const rule of learning.reusableRulesForAI || []) {
        pushUnique(
          topRules,
          followerTag ? `[+${followerTag} followers] ${rule}` : rule,
          120,
          4
        );
      }
      if (learning.outcome !== 'flop') {
        if (learning.hookFormulaLearned) {
          pushUnique(
            topWorked,
            `Hook${followerTag ? ` (+${followerTag} followers)` : ''}: ${learning.hookFormulaLearned}`,
            115,
            3
          );
        }
        for (const w of learning.whatWorked || []) {
          pushUnique(topWorked, w, 95, 3);
        }
      }
      for (const f of learning.whatDidNotWork || []) {
        pushUnique(topFailed, f, 95, 3);
      }
    }

    if (topRules.length > 0) {
      lines.push(
        `AI-LEARNED SCRIPT RULES (KEEP EXACT 6-BEAT STRUCTURE): ${topRules.join(' | ')}`
      );
    }
    if (topWorked.length > 0) {
      lines.push(`PROVEN WHAT WORKED: ${topWorked.join(' | ')}`);
    }
    if (topFailed.length > 0) {
      lines.push(`AVOID (WHAT FAILED): ${topFailed.join(' | ')}`);
    }
  }

  const topWinners = [...bangers, ...solids].slice(0, 3);
  if (topWinners.length > 0) {
    const winParts = topWinners.map((s) => {
      const hook = s.timeline[0]?.onScreenText?.trim() || s.title.trim();
      const followers = formatCompactMetric(s.performanceLog?.followersGained);
      const views = formatCompactMetric(s.performanceLog?.views);
      const saves = formatCompactMetric(s.performanceLog?.saves);
      const metrics = [
        followers ? `+${followers} followers` : '',
        views ? `${views} views` : '',
        saves ? `${saves} saves` : '',
      ]
        .filter(Boolean)
        .join(', ');
      const lesson = (s.performanceLog?.lesson || '').trim().slice(0, 85);
      return `"${hook.slice(0, 45)}"${metrics ? ` (${metrics})` : ''}${lesson ? ` — ${lesson}` : ''}`;
    });
    lines.push(
      `${hasFollowerWinners ? 'PROVEN WINNING HOOKS (RANKED BY FOLLOWERS GAINED)' : 'PROVEN WINNING HOOKS'}: ${winParts.join(' | ')}`
    );
  }

  const recentFlops = flops.slice(0, 2);
  if (recentFlops.length > 0) {
    const flopParts = recentFlops.map((s) => {
      const hook = s.timeline[0]?.onScreenText?.trim() || s.title.trim();
      const lesson = (s.performanceLog?.lesson || '').trim().slice(0, 80);
      return `"${hook.slice(0, 40)}"${lesson ? ` — ${lesson}` : ''}`;
    });
    lines.push(`AVOID (UNDERPERFORMED): ${flopParts.join(' | ')}`);
  }

  return {
    promptDigest: lines.join('\n').slice(0, 1100),
    bangerCount: bangers.length + learningBangers.length,
    flopCount: flops.length + learningFlops.length,
    totalLogged: logged.length + activeLearnings.length,
    activeLearningsCount: activeLearnings.length,
  };
}

export function normalizePerformanceOutcome(val: unknown): PerformanceOutcome {
  if (val === 'untested' || val === 'banger' || val === 'solid' || val === 'flop') return val;
  return 'untested';
}

export const FOCUS_SPRINT_GOALS: readonly string[] = [
  'Finish 1 script',
  'Clear 3 notes',
  'Film 1 Reel',
  'Build 1 carousel',
];

export const FOCUS_SPRINT_DURATIONS = [10, 15, 25] as const;

export const DEFAULT_PRODUCTION_SETTINGS: ProductionSettings = {
  videosDone: 0,
  videoGoalTarget: 30,
  seriesModeEnabled: false,
  seriesTotal: 30,
};

export function sanitizeProductionSettings(
  raw: Partial<ProductionSettings> | null | undefined
): ProductionSettings {
  const safeVideosDone = Math.max(
    0,
    Math.min(9999, Math.round(Number.isFinite(Number(raw?.videosDone)) ? Number(raw?.videosDone) : 0))
  );
  const safeGoal = Math.max(
    1,
    Math.min(
      9999,
      Math.round(
        Number.isFinite(Number(raw?.videoGoalTarget)) && Number(raw?.videoGoalTarget) > 0
          ? Number(raw?.videoGoalTarget)
          : DEFAULT_PRODUCTION_SETTINGS.videoGoalTarget
      )
    )
  );
  const safeSeriesTotal = Math.max(
    1,
    Math.min(
      365,
      Math.round(
        Number.isFinite(Number(raw?.seriesTotal)) && Number(raw?.seriesTotal) > 0
          ? Number(raw?.seriesTotal)
          : DEFAULT_PRODUCTION_SETTINGS.seriesTotal
      )
    )
  );
  const safeCameraGear =
    typeof raw?.cameraGear === 'string' && raw.cameraGear.trim()
      ? raw.cameraGear.trim().slice(0, 240)
      : '';
  const safeGravityMasterPrompt =
    typeof raw?.gravityMasterPrompt === 'string' && raw.gravityMasterPrompt.trim()
      ? raw.gravityMasterPrompt.slice(0, 16000)
      : '';
  return {
    videosDone: safeVideosDone,
    videoGoalTarget: safeGoal,
    seriesModeEnabled: raw?.seriesModeEnabled === true,
    seriesTotal: safeSeriesTotal,
    ...(safeCameraGear ? { cameraGear: safeCameraGear } : {}),
    ...(safeGravityMasterPrompt ? { gravityMasterPrompt: safeGravityMasterPrompt } : {}),
  };
}

export interface VideoGoalProgress {
  done: number;
  goal: number;
  remaining: number;
  percent: number;
  postedInAppCount: number;
  statusLabel: string;
}

export function computeVideoGoalProgress(
  settings: ProductionSettings,
  scripts: ScriptBlueprint[]
): VideoGoalProgress {
  const clean = sanitizeProductionSettings(settings);
  const postedInAppCount = scripts.filter((s) => getScriptStage(s) === 'posted').length;
  const remaining = Math.max(0, clean.videoGoalTarget - clean.videosDone);
  const percent = Math.min(100, Math.round((clean.videosDone / clean.videoGoalTarget) * 100));

  let statusLabel = 'Building Momentum';
  if (clean.videosDone === 0) {
    statusLabel = 'Ready to Start';
  } else if (clean.videosDone >= clean.videoGoalTarget) {
    statusLabel = 'Goal Reached';
  } else if (percent >= 50) {
    statusLabel = 'Past Halfway';
  }

  return {
    done: clean.videosDone,
    goal: clean.videoGoalTarget,
    remaining,
    percent,
    postedInAppCount,
    statusLabel,
  };
}

export function formatScriptSeriesPrefix(
  script: Pick<ScriptBlueprint, 'dayNumber' | 'seriesTotal'>,
  seriesModeEnabled: boolean,
  format: 'short' | 'full' = 'short'
): string {
  if (!seriesModeEnabled) return '';
  return format === 'full'
    ? `Day ${script.dayNumber}/${script.seriesTotal}`
    : `Day ${script.dayNumber}`;
}

export const SCRIPT_REDO_PRESETS: ReadonlyArray<{ label: string; instruction: string }> = [
  {
    label: 'Sharper Hook',
    instruction: 'Make the first 4 seconds much bolder and more pattern-interrupting with a stronger visual split.',
  },
  {
    label: 'Tighter Pacing',
    instruction: 'Cut all filler words and tighten every beat so it hits faster with higher retention.',
  },
  {
    label: 'Simpler Language',
    instruction: 'Rewrite in simpler, punchier everyday language without losing practical domain authority.',
  },
  {
    label: 'More Specific',
    instruction: 'Add concrete numbers, real mechanisms, frameworks, or step-by-step domain proof into the beats.',
  },
  {
    label: 'Fresh Angle',
    instruction: 'Keep the core topic but approach it from a completely fresh contrarian angle and new B-roll proof.',
  },
];

export interface ScriptRevisionPayload {
  existingScript: {
    dayNumber: number;
    seriesTotal: number;
    title: string;
    subtitle: string;
    category: string;
    targetLength: string;
    goal: string;
    studioSetup: { framingAndLighting: string; bRollNeeded: string };
    timeline: Array<{
      timeSegment: string;
      section: string;
      visualCue: string;
      onScreenText: string;
      spokenScript: string;
    }>;
    caption: string;
  };
  adjustmentInstructions: string;
  targetDurationSeconds: number;
  seriesModeEnabled: boolean;
}

export function buildScriptRevisionPayload(params: {
  script: ScriptBlueprint;
  adjustmentInstructions: string;
  targetDurationSeconds: number;
  seriesModeEnabled: boolean;
}): ScriptRevisionPayload {
  const clampedTarget = Math.max(15, Math.min(300, Math.round(params.targetDurationSeconds || 40)));
  return {
    existingScript: {
      dayNumber: params.script.dayNumber,
      seriesTotal: params.script.seriesTotal,
      title: params.script.title,
      subtitle: params.script.subtitle,
      category: params.script.category,
      targetLength: params.script.targetLength,
      goal: params.script.goal,
      studioSetup: {
        framingAndLighting: params.script.studioSetup?.framingAndLighting || '',
        bRollNeeded: params.script.studioSetup?.bRollNeeded || '',
      },
      timeline: (params.script.timeline || []).map((b) => ({
        timeSegment: b.timeSegment,
        section: b.section,
        visualCue: b.visualCue,
        onScreenText: b.onScreenText,
        spokenScript: b.spokenScript,
      })),
      caption: params.script.caption || '',
    },
    adjustmentInstructions: params.adjustmentInstructions.trim().slice(0, 1200),
    targetDurationSeconds: clampedTarget,
    seriesModeEnabled: Boolean(params.seriesModeEnabled),
  };
}
