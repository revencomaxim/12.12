import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  IdeaNote,
  IdeaNotePriority,
  ProductionFormat,
  ScriptBlueprint,
  TimelineBeat,
} from '../types/script';

export type DirectorBottleneckKind =
  | 'no_scripts'
  | 'unlogged_results'
  | 'unscheduled_ready_scripts'
  | 'hook_fatigue'
  | 'unfilmed_backlog'
  | 'momentum_on_track';

export type DirectorMissionStepKind =
  | 'launch_production_pack'
  | 'turn_idea_into_pack'
  | 'auto_schedule_week'
  | 'film_ready_script'
  | 'log_results'
  | 'run_format_pivot';

export interface DirectorSoulBriefing {
  topWinningRule?: string | null;
  topGuardrail?: string | null;
  topVoiceHabit?: string | null;
  activeRulesCount: number;
  goldenExemplarsCount: number;
  nicheLabel?: string | null;
  audienceSummary?: string | null;
}

export interface DirectorFormatFatigueSignal {
  hasFatigue: boolean;
  repeatedFormat: ProductionFormat | null;
  consecutiveCount: number;
  recommendedContrastFormat: ProductionFormat;
  headline: string;
  detail: string;
}

export interface DirectorMissionStep {
  id: string;
  order: 1 | 2 | 3;
  kind: DirectorMissionStepKind;
  title: string;
  whyItMatters: string;
  actionLabel: string;
  estimatedMinutes: number;
  completed: boolean;
  scriptId?: string;
  noteId?: string;
  suggestedTopic?: string;
  suggestedFormat?: ProductionFormat;
}

export interface DirectorSoulDiagnosis {
  bottleneck: DirectorBottleneckKind;
  bottleneckHeadline: string;
  bottleneckDetail: string;
  weeklyPace: {
    postedThisWeek: number;
    scheduledPostsThisWeek: number;
    weeklyPostTarget: number;
    readyToFilmCount: number;
    unscheduledScriptCount: number;
    unloggedPostedCount: number;
    rawIdeasCount: number;
  };
  formatMix: {
    counts: Record<string, number>;
    dominantFormat: ProductionFormat | null;
    fatigue: DirectorFormatFatigueSignal;
  };
  battlePlan: DirectorMissionStep[];
}

export interface AutonomousProductionPackInput {
  topic: string;
  niche?: string | null;
  format?: ProductionFormat;
  topWinningRule?: string | null;
  topGuardrail?: string | null;
  topVoiceHabit?: string | null;
  sourceNoteId?: string | null;
  sourceNoteBody?: string | null;
  startDateKey: string;
  existingScriptsCount?: number;
  nowIso?: string;
  idSeed?: string;
}

export interface AutonomousCalendarTaskDraft {
  dateKey: string;
  title: string;
  notes: string;
  category: CalendarPlanCategory;
  priority: IdeaNotePriority;
  linkedScriptId: string;
}

export interface AutonomousProductionPackResult {
  script: ScriptBlueprint;
  calendarTasks: AutonomousCalendarTaskDraft[];
  appliedRules: string[];
  receipts: string[];
}

const FORMAT_LABELS: Record<ProductionFormat, string> = {
  talking_head: 'Talking Head',
  voiceover_broll: 'Voiceover + B-Roll',
  cinematic_visual: 'Cinematic Visual',
  hybrid: 'Hybrid (A-Roll + B-Roll)',
  text_over_broll: 'Text Over B-Roll',
  custom_plan: 'Custom Plan',
};

const CONTRAST_FORMAT_MAP: Record<ProductionFormat, ProductionFormat> = {
  talking_head: 'voiceover_broll',
  voiceover_broll: 'talking_head',
  cinematic_visual: 'hybrid',
  hybrid: 'cinematic_visual',
  text_over_broll: 'talking_head',
  custom_plan: 'talking_head',
};

export function getProductionFormatDisplayLabel(format: ProductionFormat | string | undefined): string {
  if (!format) return 'Talking Head';
  return FORMAT_LABELS[format as ProductionFormat] || 'Talking Head';
}

export function normalizeProductionFormat(raw: unknown): ProductionFormat {
  const s = String(raw || '').trim().toLowerCase();
  if (
    s === 'talking_head' ||
    s === 'voiceover_broll' ||
    s === 'cinematic_visual' ||
    s === 'hybrid' ||
    s === 'text_over_broll' ||
    s === 'custom_plan'
  ) {
    return s;
  }
  return 'talking_head';
}

/**
 * Pure local YYYY-MM-DD offset helper immune to DST / UTC day shifts.
 */
export function formatIsoDateKeyOffset(baseDateKey: string, dayOffset: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(baseDateKey || '').trim());
  const baseDate = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
    : new Date();
  baseDate.setDate(baseDate.getDate() + Math.trunc(dayOffset));
  const y = baseDate.getFullYear();
  const m = String(baseDate.getMonth() + 1).padStart(2, '0');
  const d = String(baseDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function resolveScriptStage(script: ScriptBlueprint): string {
  return String(script.productionStage || 'scripted').trim().toLowerCase();
}

function resolveScriptFormat(script: ScriptBlueprint): ProductionFormat {
  if (script.productionFormat) return normalizeProductionFormat(script.productionFormat);
  if (script.format === 'cinematic_shot_list') return 'cinematic_visual';
  if (script.format === 'voiceover_broll') return 'voiceover_broll';
  if (script.format === 'hybrid') return 'hybrid';
  return 'talking_head';
}

function isWithinDays(isoString: string | undefined, nowMs: number, days: number): boolean {
  if (!isoString) return false;
  const t = Date.parse(isoString);
  if (!Number.isFinite(t)) return false;
  const delta = nowMs - t;
  return delta >= 0 && delta <= days * 24 * 60 * 60 * 1000;
}

/**
 * Pure Soul Diagnosis Engine:
 * Reads real scripts, notes, calendar tasks, and Phase 2 Heart Loop memory
 * to pinpoint the creator's #1 bottleneck, format fatigue, and a concrete 3-move Battle Plan.
 */
export function diagnoseCreatorSoul(params: {
  scripts: ScriptBlueprint[];
  notes: IdeaNote[];
  calendarTasks: CalendarPlanItem[];
  weekDateKeys: string[];
  weeklyPostTarget: number;
  briefing?: DirectorSoulBriefing | null;
  niche?: string | null;
  nowMs?: number;
}): DirectorSoulDiagnosis {
  const nowMs = params.nowMs ?? Date.now();
  const activeScripts = (params.scripts || []).filter((s) => !s.archived);
  const activeNotes = (params.notes || []).filter(
    (n) => String(n.status || '').toLowerCase() !== 'archived' && String(n.status || '').toLowerCase() !== 'done'
  );
  const calendarTasks = params.calendarTasks || [];
  const weekKeySet = new Set(params.weekDateKeys || []);
  const target = Math.max(1, Math.min(14, Math.round(params.weeklyPostTarget || 3)));
  const briefing = params.briefing || null;
  const rawNiche = String(params.niche || briefing?.nicheLabel || '').trim();
  const cleanNiche = /^(custom niche|general|default|none|other)$/i.test(rawNiche)
    ? ''
    : rawNiche;

  // 1. Real pipeline counts
  const scheduledScriptIds = new Set(
    calendarTasks
      .filter((t) => weekKeySet.has(t.dateKey) && t.linkedScriptId)
      .map((t) => String(t.linkedScriptId))
  );

  const scheduledPostsThisWeek = calendarTasks.filter(
    (t) => weekKeySet.has(t.dateKey) && t.category === 'post'
  ).length;

  const postedScripts = activeScripts.filter((s) => resolveScriptStage(s) === 'posted');
  const postedThisWeek = postedScripts.filter((s) =>
    isWithinDays(s.performanceLog?.loggedAt || s.updatedAt || s.createdAt, nowMs, 7)
  ).length;

  const unloggedPosted = postedScripts.filter((s) => {
    const perf = s.performanceLog;
    if (!perf) return true;
    const hasOutcome =
      perf.outcome === 'banger' || perf.outcome === 'solid' || perf.outcome === 'flop';
    const hasMetric =
      Number(perf.views || 0) > 0 ||
      Number(perf.likes || 0) > 0 ||
      Number(perf.saves || 0) > 0;
    return !hasOutcome && !hasMetric;
  });

  const readyToFilmScripts = activeScripts.filter((s) => {
    const stage = resolveScriptStage(s);
    return stage === 'scripted' || stage === 'idea';
  });

  const unscheduledReadyScripts = activeScripts.filter(
    (s) => resolveScriptStage(s) !== 'posted' && !scheduledScriptIds.has(s.id)
  );

  // 2. Format mix & consecutive fatigue check (sorted newest first)
  const recentSorted = [...activeScripts].sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.createdAt || '') || 0;
    const tb = Date.parse(b.updatedAt || b.createdAt || '') || 0;
    return tb - ta;
  });

  const formatCounts: Record<string, number> = {};
  for (const s of recentSorted) {
    const fmt = resolveScriptFormat(s);
    formatCounts[fmt] = (formatCounts[fmt] || 0) + 1;
  }

  let dominantFormat: ProductionFormat | null = null;
  let dominantCount = 0;
  for (const [fmt, count] of Object.entries(formatCounts)) {
    if (count > dominantCount) {
      dominantCount = count;
      dominantFormat = fmt as ProductionFormat;
    }
  }

  let consecutiveCount = 0;
  const latestFormat = recentSorted.length > 0 ? resolveScriptFormat(recentSorted[0]) : null;
  if (latestFormat) {
    for (const s of recentSorted) {
      if (resolveScriptFormat(s) === latestFormat) {
        consecutiveCount += 1;
      } else {
        break;
      }
    }
  }

  const hasFatigue = Boolean(latestFormat && consecutiveCount >= 3);
  const recommendedContrastFormat: ProductionFormat = latestFormat
    ? CONTRAST_FORMAT_MAP[latestFormat]
    : 'talking_head';

  const fatigue: DirectorFormatFatigueSignal = hasFatigue && latestFormat
    ? {
        hasFatigue: true,
        repeatedFormat: latestFormat,
        consecutiveCount,
        recommendedContrastFormat,
        headline: `${consecutiveCount} consecutive ${getProductionFormatDisplayLabel(latestFormat)} drafts`,
        detail: `Switch your next pack to ${getProductionFormatDisplayLabel(
          recommendedContrastFormat
        )} to break visual monotony and test a fresh retention pattern.`,
      }
    : {
        hasFatigue: false,
        repeatedFormat: latestFormat,
        consecutiveCount,
        recommendedContrastFormat,
        headline:
          activeScripts.length === 0
            ? 'Clean slate ready for your first format'
            : `Balanced format rotation (${Object.keys(formatCounts).length} active ${
                Object.keys(formatCounts).length === 1 ? 'format' : 'formats'
              })`,
        detail:
          activeScripts.length === 0
            ? 'Launch a Production Pack below to build your first scripted beat sheet and 3-day schedule.'
            : `Next contrast option ready: ${getProductionFormatDisplayLabel(
                recommendedContrastFormat
              )}.`,
      };

  // 3. Pinpoint #1 Bottleneck
  let bottleneck: DirectorBottleneckKind = 'momentum_on_track';
  let bottleneckHeadline = `On pace for your ${target}/week publishing target`;
  let bottleneckDetail =
    briefing?.topWinningRule
      ? `New packs are guided by your top winning pattern: "${briefing.topWinningRule}".`
      : 'Keep shipping scripted videos into Film and Post blocks so your playbook keeps getting sharper.';

  if (activeScripts.length === 0) {
    bottleneck = 'no_scripts';
    bottleneckHeadline = translateFromActiveLanguage(
      'workspace:directorEngine.zeroScriptsHeadline',
      undefined,
      'Zero scripted videos in your pipeline yet'
    );
    bottleneckDetail =
      activeNotes.length > 0
        ? translateFromActiveLanguage(
            'workspace:directorEngine.zeroScriptsFromNotes',
            { count: activeNotes.length },
            `You have ${activeNotes.length} captured ${
              activeNotes.length === 1 ? 'idea' : 'ideas'
            }. Turn one into a full Script + 3-day Film/Edit/Post pack in one click below.`
          )
        : translateFromActiveLanguage(
            'workspace:directorEngine.zeroScriptsEmpty',
            undefined,
            'Launch your first Production Pack below to generate a 4-beat script and schedule Film, Edit, and Post automatically.'
          );
  } else if (unloggedPosted.length > 0) {
    bottleneck = 'unlogged_results';
    bottleneckHeadline = `${unloggedPosted.length} posted ${
      unloggedPosted.length === 1 ? 'video is' : 'videos are'
    } missing results`;
    bottleneckDetail =
      'Logging outcomes takes 10 seconds and unlocks Winning Patterns and Top Examples in your playbook.';
  } else if (unscheduledReadyScripts.length > 0 && scheduledPostsThisWeek < target) {
    bottleneck = 'unscheduled_ready_scripts';
    bottleneckHeadline = `${unscheduledReadyScripts.length} ready ${
      unscheduledReadyScripts.length === 1 ? 'script is' : 'scripts are'
    } not on this week’s calendar`;
    bottleneckDetail = `Lock ${Math.min(
      unscheduledReadyScripts.length,
      Math.max(1, target - scheduledPostsThisWeek)
    )} Film & Post blocks onto your week so drafts actually get filmed.`;
  } else if (hasFatigue) {
    bottleneck = 'hook_fatigue';
    bottleneckHeadline = `Creative fatigue warning: ${fatigue.headline}`;
    bottleneckDetail = fatigue.detail;
  } else if (readyToFilmScripts.length >= 2) {
    bottleneck = 'unfilmed_backlog';
    bottleneckHeadline = `${readyToFilmScripts.length} scripts waiting for camera time`;
    bottleneckDetail = `Pick "${readyToFilmScripts[0].title}" and knock out a 15-minute batch filming pass before writing more drafts.`;
  } else if (scheduledPostsThisWeek + postedThisWeek < target) {
    bottleneck = 'unscheduled_ready_scripts';
    bottleneckHeadline = `${scheduledPostsThisWeek}/${target} post slots booked for this week`;
    bottleneckDetail = `Launch ${Math.max(
      1,
      target - (scheduledPostsThisWeek + postedThisWeek)
    )} more Production ${
      target - (scheduledPostsThisWeek + postedThisWeek) === 1 ? 'Pack' : 'Packs'
    } or click Auto-Plan Week to lock your full ${target}/week publishing cadence.`;
  }

  // 4. Construct 3 concrete, ordered, directly executable Battle Plan moves
  const moves: Omit<DirectorMissionStep, 'order'>[] = [];
  const usedKinds = new Set<DirectorMissionStepKind>();

  const pushMove = (move: Omit<DirectorMissionStep, 'order'>) => {
    if (moves.length >= 3 || usedKinds.has(move.kind)) return;
    usedKinds.add(move.kind);
    moves.push(move);
  };

  // Move priority A: Unlogged posted video -> close the Heart Loop
  if (unloggedPosted.length > 0) {
    const firstUnlogged = unloggedPosted[0];
    pushMove({
      id: `move-log-${firstUnlogged.id}`,
      kind: 'log_results',
      title: `Log results for "${firstUnlogged.title}"`,
      whyItMatters:
        'Feeds real views and outcome lessons back into your playbook so future packs replicate what worked.',
      actionLabel: 'Open Results',
      estimatedMinutes: 2,
      completed: false,
      scriptId: firstUnlogged.id,
    });
  }

  // Move priority B: Turn top raw Idea Note into an Autonomous Production Pack
  if (activeNotes.length > 0) {
    const topNote = [...activeNotes].sort((a, b) => {
      const pScore = (p?: string) => (p === 'urgent' ? 3 : p === 'important' ? 2 : 1);
      return pScore(b.priority) - pScore(a.priority);
    })[0];
    pushMove({
      id: `move-note-pack-${topNote.id}`,
      kind: 'turn_idea_into_pack',
      title: `Convert "${topNote.title}" into a full Production Pack`,
      whyItMatters: briefing?.topWinningRule
        ? `Generates a 4-beat script + Film/Edit/Post schedule steered by: "${briefing.topWinningRule.slice(0, 72)}".`
        : 'Turns your raw note into a 4-beat retention script plus Film, Edit, and Post blocks in one click.',
      actionLabel: 'Build Pack',
      estimatedMinutes: 1,
      completed: false,
      noteId: topNote.id,
      suggestedTopic: topNote.title,
      suggestedFormat: hasFatigue ? recommendedContrastFormat : 'talking_head',
    });
  }

  // Move priority C: Auto-schedule unscheduled scripts onto the week
  if (unscheduledReadyScripts.length > 0 && scheduledPostsThisWeek < target) {
    pushMove({
      id: 'move-auto-schedule-week',
      kind: 'auto_schedule_week',
      title: `Auto-schedule ${Math.min(
        unscheduledReadyScripts.length,
        Math.max(1, target - scheduledPostsThisWeek)
      )} Film & Post blocks this week`,
      whyItMatters: `Closes your weekly gap (${scheduledPostsThisWeek}/${target} posts scheduled) using scripts you already drafted.`,
      actionLabel: 'Schedule Week',
      estimatedMinutes: 1,
      completed: false,
    });
  }

  // Move priority D: Film closest ready script
  if (readyToFilmScripts.length > 0) {
    const leadScript = readyToFilmScripts[0];
    pushMove({
      id: `move-film-${leadScript.id}`,
      kind: 'film_ready_script',
      title: `Film "${leadScript.title}"`,
      whyItMatters:
        'Open teleprompter & shot beats directly so your highest-readiness script moves from Scripted to Shot.',
      actionLabel: 'Start Filming',
      estimatedMinutes: 15,
      completed: false,
      scriptId: leadScript.id,
    });
  }

  // Move priority E: Format contrast pivot when fatigue is detected
  if (hasFatigue) {
    pushMove({
      id: `move-format-pivot-${recommendedContrastFormat}`,
      kind: 'run_format_pivot',
      title: `Launch a ${getProductionFormatDisplayLabel(recommendedContrastFormat)} contrast pack`,
      whyItMatters: fatigue.detail,
      actionLabel: 'Prep Contrast Pack',
      estimatedMinutes: 1,
      completed: false,
      suggestedFormat: recommendedContrastFormat,
      suggestedTopic: cleanNiche
        ? translateFromActiveLanguage(
            'workspace:directorEngine.contrastTopicNiche',
            { niche: cleanNiche },
            `One behind-the-scenes ${cleanNiche} breakdown most creators hide`
          )
        : translateFromActiveLanguage(
            'workspace:directorEngine.contrastTopicGeneric',
            undefined,
            'One behind-the-scenes breakdown most creators skip'
          ),
    });
  }

  // Fill remaining slots up to 3 so the Battle Plan is always complete and actionable
  if (moves.length < 3) {
    pushMove({
      id: 'move-launch-fresh-pack',
      kind: 'launch_production_pack',
      title: cleanNiche
        ? translateFromActiveLanguage(
            'workspace:directorEngine.launchNichePackTitle',
            { niche: cleanNiche },
            `Launch a new ${cleanNiche} Production Pack`
          )
        : translateFromActiveLanguage(
            'workspace:directorEngine.launchFreshPackTitle',
            undefined,
            'Launch a fresh 4-beat Production Pack'
          ),
      whyItMatters:
        briefing?.topWinningRule
          ? translateFromActiveLanguage(
              'workspace:directorEngine.launchPackRuleWhy',
              { rule: briefing.topWinningRule.slice(0, 68) },
              `Pre-applies your active pattern ("${briefing.topWinningRule.slice(0, 68)}") to script + 3-day schedule.`
            )
          : translateFromActiveLanguage(
              'workspace:directorEngine.launchPackDefaultWhy',
              undefined,
              'Creates a complete 4-beat retention script and schedules Film, Edit, and Post in one click.'
            ),
      actionLabel: translateFromActiveLanguage(
        'workspace:directorEngine.focusLauncher',
        undefined,
        'Focus Launcher'
      ),
      estimatedMinutes: 2,
      completed: false,
      suggestedFormat: recommendedContrastFormat,
      suggestedTopic: cleanNiche
        ? `The ${cleanNiche} mistake costing beginners half their results`
        : 'The counterintuitive mistake costing creators half their retention',
    });
  }

  if (moves.length < 3) {
    pushMove({
      id: 'move-schedule-week-fallback',
      kind: 'auto_schedule_week',
      title: translateFromActiveLanguage(
        'workspace:directorEngine.lockWeeklyRhythmTitle',
        { target },
        `Lock your ${target}/week Film & Post rhythm`
      ),
      whyItMatters:
        scheduledPostsThisWeek >= target
          ? translateFromActiveLanguage(
              'workspace:directorEngine.weekLockedWhy',
              { count: scheduledPostsThisWeek },
              `Your week already has ${scheduledPostsThisWeek} post slots locked — keep every block moving to Done.`
            )
          : translateFromActiveLanguage(
              'workspace:directorEngine.weekOpenSlotsWhy',
              { scheduled: scheduledPostsThisWeek, target },
              `You have ${scheduledPostsThisWeek}/${target} post slots booked this week. Auto-fill open days in one click.`
            ),
      actionLabel: translateFromActiveLanguage(
        'workspace:directorEngine.scheduleWeek',
        undefined,
        'Schedule Week'
      ),
      estimatedMinutes: 1,
      completed: scheduledPostsThisWeek >= target,
    });
  }

  if (moves.length < 3) {
    pushMove({
      id: 'move-review-heart-loop',
      kind: 'log_results',
      title: translateFromActiveLanguage(
        'workspace:directorEngine.reviewResultsTitle',
        undefined,
        'Review Results & Active Patterns'
      ),
      whyItMatters:
        briefing && briefing.activeRulesCount > 0
          ? translateFromActiveLanguage(
              'workspace:directorEngine.activePatternsWhy',
              { count: briefing.activeRulesCount },
              `${briefing.activeRulesCount} learned ${
                briefing.activeRulesCount === 1 ? 'pattern is' : 'patterns are'
              } active — log new posts to sharpen them further.`
            )
          : translateFromActiveLanguage(
              'workspace:directorEngine.logNextReelWhy',
              undefined,
              'Log your next posted Reel in Results & Hooks to start building Winning Patterns and Top Examples.'
            ),
      actionLabel: translateFromActiveLanguage(
        'workspace:directorEngine.openResults',
        undefined,
        'Open Results'
      ),
      estimatedMinutes: 2,
      completed: false,
    });
  }

  const battlePlan: DirectorMissionStep[] = moves.slice(0, 3).map((m, idx) => ({
    ...m,
    order: (idx + 1) as 1 | 2 | 3,
  }));

  return {
    bottleneck,
    bottleneckHeadline,
    bottleneckDetail,
    weeklyPace: {
      postedThisWeek,
      scheduledPostsThisWeek,
      weeklyPostTarget: target,
      readyToFilmCount: readyToFilmScripts.length,
      unscheduledScriptCount: unscheduledReadyScripts.length,
      unloggedPostedCount: unloggedPosted.length,
      rawIdeasCount: activeNotes.length,
    },
    formatMix: {
      counts: formatCounts,
      dominantFormat,
      fatigue,
    },
    battlePlan,
  };
}

/**
 * Pure Legs Pack Builder:
 * Atomically constructs a synchronized 4-beat retention ScriptBlueprint + 3 linked
 * Calendar milestones (Film -> Edit -> Post) steered by active Brain/Heart Loop rules.
 */
export function buildAutonomousProductionPack(
  input: AutonomousProductionPackInput
): AutonomousProductionPackResult {
  const cleanTopic = String(input.topic || '').trim().replace(/\s+/g, ' ').slice(0, 140);
  if (!cleanTopic) {
    throw new Error('Enter a topic or pick an idea note to build a Production Pack.');
  }

  const format = normalizeProductionFormat(input.format);
  const nowIso = input.nowIso || new Date().toISOString();
  const seed = String(input.idSeed || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  const scriptId = `pack-${seed}`;
  const cleanNiche = String(input.niche || '').trim();
  const noteContext = String(input.sourceNoteBody || '').trim().slice(0, 260);
  const winningRule = String(input.topWinningRule || '').trim();
  const guardrail = String(input.topGuardrail || '').trim();
  const voiceHabit = String(input.topVoiceHabit || '').trim();

  const appliedRules = [
    winningRule ? `Winning Pattern: ${winningRule}` : '',
    guardrail ? `Flop Guardrail: ${guardrail}` : '',
    voiceHabit ? `Voice Habit: ${voiceHabit}` : '',
  ].filter(Boolean);

  const isSilentVisual = format === 'cinematic_visual';

  const hookLine = isSilentVisual
    ? ''
    : `Stop guessing on ${cleanTopic.toLowerCase()} — here is the exact shift that changed my results.`;
  const tensionLine = isSilentVisual
    ? ''
    : noteContext
      ? `Most people overcomplicate this. ${noteContext}`
      : `Most ${cleanNiche || 'creators'} spend hours fixing the wrong part while the real bottleneck sits in the first 3 seconds.`;
  const proofLine = isSilentVisual
    ? ''
    : `Do this 3-part check instead: strip the filler opening, show the concrete proof frame immediately, and cut straight into the step-by-step payoff.`;
  const payoffLine = isSilentVisual
    ? ''
    : `Save this breakdown before your next shoot so you do not lose retention on the opener.`;

  const timeline: TimelineBeat[] = [
    {
      id: `${scriptId}-b1`,
      timeSegment: '0:00–0:03',
      section: 'Hook',
      visualCue:
        format === 'voiceover_broll'
          ? 'Tight macro action shot of the key problem in motion, quick hard cut on beat 1.'
          : format === 'cinematic_visual'
            ? 'Wide-to-tight match cut with crisp natural key light and immediate movement.'
            : 'Direct eye-line medium close-up, lean slightly forward on the first word.',
      onScreenText: cleanTopic.length <= 42 ? cleanTopic : `${cleanTopic.slice(0, 39)}…`,
      spokenScript: hookLine,
      ...(format === 'voiceover_broll' ? { voiceover: hookLine } : {}),
      deliveryNote: winningRule
        ? `Steered by Winning Pattern: ${winningRule.slice(0, 90)}`
        : 'Zero warm-up greeting — land the tension immediately.',
      targetDurationSeconds: 3,
    },
    {
      id: `${scriptId}-b2`,
      timeSegment: '0:03–0:14',
      section: 'Context & Friction',
      visualCue:
        format === 'voiceover_broll' || format === 'hybrid'
          ? 'Cut to real screen/workspace proof showing the common mistake side-by-side.'
          : 'Punch in 112% on the key contrast phrase to reset visual attention.',
      onScreenText: 'Why most attempts stall early',
      spokenScript: tensionLine,
      ...(format === 'voiceover_broll' ? { voiceover: tensionLine } : {}),
      deliveryNote: guardrail
        ? `Guardrail active: ${guardrail.slice(0, 90)}`
        : 'Keep sentences tight and concrete.',
      targetDurationSeconds: 11,
    },
    {
      id: `${scriptId}-b3`,
      timeSegment: '0:14–0:36',
      section: 'Core Proof & Steps',
      visualCue:
        'Walk through the 3 concrete visual beats with clean on-screen step markers and a real result frame.',
      onScreenText: '1. Cut intro · 2. Show proof · 3. Payoff',
      spokenScript: proofLine,
      ...(format === 'voiceover_broll' ? { voiceover: proofLine } : {}),
      deliveryNote: voiceHabit
        ? `Voice habit applied: ${voiceHabit.slice(0, 90)}`
        : 'Speak like you are walking one peer through your real setup.',
      targetDurationSeconds: 22,
    },
    {
      id: `${scriptId}-b4`,
      timeSegment: '0:36–0:44',
      section: 'Payoff & Save Trigger',
      visualCue: 'Final before/after proof shot holding steady for 1.5s before clean cut.',
      onScreenText: 'Save for your next shoot',
      spokenScript: payoffLine,
      ...(format === 'voiceover_broll' ? { voiceover: payoffLine } : {}),
      deliveryNote: 'Clean, confident ending — no rambling sign-off.',
      targetDurationSeconds: 8,
    },
  ];

  const fullSpokenScript = timeline
    .map((b) => b.spokenScript)
    .filter(Boolean)
    .join('\n\n');

  const dayNumber = Math.max(1, (input.existingScriptsCount || 0) + 1);

  const script: ScriptBlueprint = {
    id: scriptId,
    dayNumber,
    seriesTotal: Math.max(30, dayNumber),
    title: cleanTopic,
    subtitle: `${getProductionFormatDisplayLabel(format)} · Autonomous Production Pack`,
    category: cleanNiche || 'Growth',
    targetLength: '40–45s',
    targetDurationSeconds: 44,
    goal: `Publish-ready ${getProductionFormatDisplayLabel(format)} pack built by Creative Director.`,
    format:
      format === 'cinematic_visual'
        ? 'cinematic_shot_list'
        : format === 'voiceover_broll'
          ? 'voiceover_broll'
          : format === 'hybrid'
            ? 'hybrid'
            : 'talking_head',
    productionFormat: format,
    full_spoken_script: fullSpokenScript,
    timeline,
    studioSetup: {
      framingAndLighting:
        format === 'cinematic_visual'
          ? 'Single directional key light with natural depth separation and crisp foreground motion.'
          : 'Eye-level medium close-up, clean directional key light, uncluttered background.',
      bRollNeeded:
        '3 short proof clips (2–3s each) illustrating the mistake, the fix in action, and the finished result.',
    },
    audioDirection:
      format === 'cinematic_visual'
        ? 'Tactile room tone + crisp foley accents on each cut.'
        : 'Clean close-mic voice + subtle low-bed rhythm track under the proof section.',
    productionStage: 'scripted',
    caption:
      appliedRules.length > 0
        ? `${cleanTopic}\n\nSave this before your next shoot.`
        : `${cleanTopic}\n\nSave this breakdown before your next shoot.`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const filmDateKey = formatIsoDateKeyOffset(input.startDateKey, 0);
  const editDateKey = formatIsoDateKeyOffset(input.startDateKey, 1);
  const postDateKey = formatIsoDateKeyOffset(input.startDateKey, 2);

  const calendarTasks: AutonomousCalendarTaskDraft[] = [
    {
      dateKey: filmDateKey,
      title: `Film: ${cleanTopic}`,
      notes: `${getProductionFormatDisplayLabel(format)} · 4 beats (~44s). ${
        appliedRules[0] || 'Open teleprompter directly from this task.'
      }`,
      category: 'film',
      priority: 'important',
      linkedScriptId: scriptId,
    },
    {
      dateKey: editDateKey,
      title: `Edit: ${cleanTopic}`,
      notes: 'Tighten 0–3s hook pacing, add kinetic captions on Beat 1, and drop proof B-roll.',
      category: 'edit',
      priority: 'normal',
      linkedScriptId: scriptId,
    },
    {
      dateKey: postDateKey,
      title: `Post: ${cleanTopic}`,
      notes: 'Publish Reel and log 48h results in Plan → Results & Hooks to train your Brain.',
      category: 'post',
      priority: 'important',
      linkedScriptId: scriptId,
    },
  ];

  const receipts = [
    `Drafted 4-beat ${getProductionFormatDisplayLabel(format)} script "${cleanTopic}"`,
    `Scheduled Film (${filmDateKey}), Edit (${editDateKey}), and Post (${postDateKey}) on your Weekly Calendar`,
    appliedRules.length > 0
      ? `Steered by ${appliedRules.length} active Brain ${
          appliedRules.length === 1 ? 'rule' : 'rules'
        }`
      : 'Ready for camera & teleprompter immediately',
  ];

  return {
    script,
    calendarTasks,
    appliedRules,
    receipts,
  };
}
