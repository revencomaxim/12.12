import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, FileText, Loader2, Play, RefreshCw, Video } from 'lucide-react';
import type {
  CalendarPlanItem,
  IdeaNote,
  ProductionFormat,
  ScriptBlueprint,
} from '../types/script';
import { aiFetch } from '../utils/aiClientUtils';
import { emitEcosystemEvent, subscribeEcosystemEvent } from '../utils/ecosystemBus';
import {
  diagnoseCreatorSoul,
  getProductionFormatDisplayLabel,
  type AutonomousCalendarTaskDraft,
  type DirectorMissionStep,
  type DirectorSoulBriefing,
} from '../utils/creativeDirectorEngine';

export interface CreativeDirectorCompassProps {
  userId?: string | null;
  profileId?: string | null;
  creatorNiche?: string | null;
  scripts: ScriptBlueprint[];
  notes: IdeaNote[];
  calendarTasks: CalendarPlanItem[];
  weekDateKeys: string[];
  todayDateKey: string;
  weeklyPostTarget: number;
  onCommitProductionPack: (pack: {
    script: ScriptBlueprint;
    calendarTasks: AutonomousCalendarTaskDraft[];
  }) => void;
  onRunAutoScheduleWeek: () => void;
  onOpenScript: (scriptId: string) => void;
  onStartFilmingScript: (scriptId: string) => void;
  onOpenResultsTab?: () => void;
}

const PACK_FORMAT_OPTIONS: Array<{ id: ProductionFormat; shortLabel: string }> = [
  { id: 'talking_head', shortLabel: 'Talking Head' },
  { id: 'voiceover_broll', shortLabel: 'VO + B-Roll' },
  { id: 'cinematic_visual', shortLabel: 'Cinematic' },
  { id: 'hybrid', shortLabel: 'Hybrid' },
];

interface ExecutedPackReceipt {
  scriptId: string;
  scriptTitle: string;
  formatLabel: string;
  receipts: string[];
  appliedRules: string[];
}

export const CreativeDirectorCompass: React.FC<CreativeDirectorCompassProps> = ({
  userId,
  profileId,
  creatorNiche,
  scripts,
  notes,
  calendarTasks,
  weekDateKeys,
  todayDateKey,
  weeklyPostTarget,
  onCommitProductionPack,
  onRunAutoScheduleWeek,
  onOpenScript,
  onStartFilmingScript,
  onOpenResultsTab,
}) => {
  const safeProfileId = (profileId || '').trim() || 'profile-primary';
  const topicInputRef = useRef<HTMLInputElement | null>(null);

  const [briefing, setBriefing] = useState<DirectorSoulBriefing | null>(null);
  const [isLoadingPulse, setIsLoadingPulse] = useState(true);
  const [topicInput, setTopicInput] = useState('');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<ProductionFormat>('talking_head');
  const [isLaunchingPack, setIsLaunchingPack] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<ExecutedPackReceipt | null>(null);

  const loadPulse = useCallback(async () => {
    setIsLoadingPulse(true);
    try {
      const res = await aiFetch(
        `/api/director/pulse?profileId=${encodeURIComponent(safeProfileId)}`
      );
      if (!res.ok) {
        setBriefing(null);
        return;
      }
      const data = (await res.json()) as { briefing?: DirectorSoulBriefing };
      setBriefing(data.briefing || null);
    } catch {
      setBriefing(null);
    } finally {
      setIsLoadingPulse(false);
    }
  }, [safeProfileId]);

  useEffect(() => {
    void loadPulse();
  }, [loadPulse, userId]);

  useEffect(() => {
    const unsub = subscribeEcosystemEvent('scripts:updated', () => {
      void loadPulse();
    });
    return () => unsub();
  }, [loadPulse]);

  const activeNotes = useMemo(
    () =>
      (notes || [])
        .filter(
          (n) =>
            String(n.status || '').toLowerCase() !== 'archived' &&
            String(n.status || '').toLowerCase() !== 'done'
        )
        .slice(0, 3),
    [notes]
  );

  const diagnosis = useMemo(
    () =>
      diagnoseCreatorSoul({
        scripts,
        notes,
        calendarTasks,
        weekDateKeys,
        weeklyPostTarget,
        briefing,
        niche: creatorNiche,
      }),
    [scripts, notes, calendarTasks, weekDateKeys, weeklyPostTarget, briefing, creatorNiche]
  );

  const executeProductionPack = useCallback(
    async (overrides?: {
      topic?: string;
      format?: ProductionFormat;
      noteId?: string | null;
      noteBody?: string | null;
    }) => {
      const finalTopic = String(overrides?.topic ?? topicInput).trim();
      if (!finalTopic) {
        setLaunchError('Enter a video topic or select one of your notes first.');
        topicInputRef.current?.focus();
        return;
      }
      if (isLaunchingPack) return;

      const finalFormat = overrides?.format ?? selectedFormat;
      const matchedNote =
        (overrides?.noteId
          ? activeNotes.find((n) => n.id === overrides.noteId)
          : selectedNoteId
            ? activeNotes.find((n) => n.id === selectedNoteId)
            : null) || null;

      setIsLaunchingPack(true);
      setLaunchError(null);
      try {
        const res = await aiFetch('/api/director/execute-pack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: safeProfileId,
            topic: finalTopic,
            format: finalFormat,
            niche: creatorNiche || briefing?.nicheLabel || '',
            noteId: matchedNote?.id || null,
            noteBody: overrides?.noteBody ?? matchedNote?.content ?? null,
            startDateKey: todayDateKey,
            existingScriptsCount: scripts.length,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          script?: ScriptBlueprint;
          calendarTasks?: AutonomousCalendarTaskDraft[];
          receipts?: string[];
          appliedRules?: string[];
          error?: string;
        };

        if (!res.ok || !data.script || !Array.isArray(data.calendarTasks)) {
          throw new Error(data.error || 'Could not launch Production Pack right now.');
        }

        onCommitProductionPack({
          script: data.script,
          calendarTasks: data.calendarTasks,
        });
        emitEcosystemEvent('scripts:updated', {
          source: 'director-autonomous-pack',
          itemId: data.script.id,
        });
        setLastReceipt({
          scriptId: data.script.id,
          scriptTitle: data.script.title,
          formatLabel: getProductionFormatDisplayLabel(finalFormat),
          receipts: Array.isArray(data.receipts) ? data.receipts : [],
          appliedRules: Array.isArray(data.appliedRules) ? data.appliedRules : [],
        });
        setTopicInput('');
        setSelectedNoteId(null);
      } catch (err) {
        setLaunchError(
          err instanceof Error ? err.message : 'Could not execute Production Pack.'
        );
      } finally {
        setIsLaunchingPack(false);
      }
    },
    [
      activeNotes,
      briefing?.nicheLabel,
      creatorNiche,
      isLaunchingPack,
      onCommitProductionPack,
      safeProfileId,
      scripts.length,
      selectedFormat,
      selectedNoteId,
      todayDateKey,
      topicInput,
    ]
  );

  const handleRunBattlePlanMove = (move: DirectorMissionStep) => {
    if (move.kind === 'auto_schedule_week') {
      onRunAutoScheduleWeek();
      return;
    }
    if (move.kind === 'film_ready_script' && move.scriptId) {
      onStartFilmingScript(move.scriptId);
      return;
    }
    if (move.kind === 'log_results') {
      if (onOpenResultsTab) {
        onOpenResultsTab();
      } else if (move.scriptId) {
        onOpenScript(move.scriptId);
      }
      return;
    }
    if (move.kind === 'turn_idea_into_pack' && move.suggestedTopic) {
      const matched = move.noteId ? notes.find((n) => n.id === move.noteId) : undefined;
      setSelectedFormat(move.suggestedFormat || 'talking_head');
      void executeProductionPack({
        topic: move.suggestedTopic,
        format: move.suggestedFormat || 'talking_head',
        noteId: matched?.id || null,
        noteBody: matched?.content || null,
      });
      return;
    }
    // Pre-fill launcher & focus input for run_format_pivot / launch_production_pack
    if (move.suggestedFormat) setSelectedFormat(move.suggestedFormat);
    if (move.suggestedTopic) setTopicInput(move.suggestedTopic);
    setSelectedNoteId(null);
    setLaunchError(null);
    topicInputRef.current?.focus();
  };

  return (
    <section
      aria-label="Creative Director Compass"
      data-testid="creative-director-compass"
      className="rounded-2xl border border-white/[0.08] bg-[#11151B] p-4 sm:p-5 space-y-4"
    >
      {/* Header Row: Soul Status + Live Brain/Heart Sync Metadata */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-[#94A3B8] tabular-nums">
            <span className="uppercase tracking-[0.09em] text-[#8b5cf6] font-medium">
              Creative Director
            </span>
            <span className="hidden sm:inline text-white/25" aria-hidden="true">
              ·
            </span>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{briefing?.activeRulesCount ?? 0} Active Patterns</span>
              <span className="text-white/25" aria-hidden="true">
                ·
              </span>
              <span>{briefing?.goldenExemplarsCount ?? 0} Top Examples</span>
              <span className="text-white/25" aria-hidden="true">
                ·
              </span>
              <span>
                {diagnosis.weeklyPace.readyToFilmCount} Ready to Film
              </span>
            </div>
          </div>
          <h2
            data-testid="director-bottleneck-headline"
            className="text-sm sm:text-base font-semibold text-[#F8FAFC] leading-snug"
          >
            {diagnosis.bottleneckHeadline}
          </h2>
          <p className="text-xs text-[#94A3B8] leading-relaxed max-w-3xl">
            {diagnosis.bottleneckDetail}
          </p>
        </div>

        <button
          type="button"
          data-testid="director-pulse-refresh-btn"
          disabled={isLoadingPulse}
          onClick={() => void loadPulse()}
          className="self-start min-h-[40px] sm:min-h-[34px] px-3 py-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] hover:border-white/[0.2] hover:bg-white/[0.06] text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isLoadingPulse ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh Brief</span>
        </button>
      </div>

      {/* Format Mix & Active Steering Strip (clean unboxed hairline separator) */}
      <div className="border-t border-white/[0.07] pt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
        <div className="min-w-0">
          <span
            className={
              diagnosis.formatMix.fatigue.hasFatigue
                ? 'font-medium text-violet-300'
                : 'font-medium text-[#CBD5E1]'
            }
          >
            Format Mix: {diagnosis.formatMix.fatigue.headline}
          </span>
          <span className="text-[#94A3B8] ml-1.5">
            — {diagnosis.formatMix.fatigue.detail}
          </span>
        </div>
        {briefing?.topWinningRule && (
          <div className="text-[11px] font-mono text-emerald-300 sm:text-right shrink-0 max-w-md truncate">
            Active Winner: {briefing.topWinningRule}
          </div>
        )}
      </div>

      {/* 2-Column Split: Left = 3-Move Battle Plan (Soul), Right = 1-Click Pack Launcher (Legs) */}
      <div className="border-t border-white/[0.07] pt-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: 3-Move Weekly Battle Plan */}
        <div className="lg:col-span-7 space-y-2.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#F8FAFC] tracking-tight">
              This Week&apos;s 3-Move Battle Plan
            </h3>
            <span className="text-[11px] font-mono text-[#94A3B8] tabular-nums">
              {diagnosis.weeklyPace.scheduledPostsThisWeek}/
              {diagnosis.weeklyPace.weeklyPostTarget} posts booked
            </span>
          </div>

          <ol
            data-testid="director-battle-plan-list"
            className="divide-y divide-white/[0.07] border-t border-white/[0.07]"
          >
            {diagnosis.battlePlan.map((move) => (
              <li
                key={move.id}
                data-testid={`director-move-${move.order}`}
                className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-[11px] text-[#8b5cf6] tabular-nums shrink-0">
                      0{move.order}.
                    </span>
                    <span className="text-xs sm:text-[13px] font-medium text-[#F8FAFC] leading-snug">
                      {move.title}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#94A3B8] leading-snug pl-6">
                    {move.whyItMatters}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`director-move-cta-${move.order}`}
                  disabled={isLaunchingPack}
                  onClick={() => handleRunBattlePlanMove(move)}
                  className="ml-6 sm:ml-0 self-start sm:self-center min-h-[40px] sm:min-h-[34px] px-3 py-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.03] hover:border-[#8b5cf6]/60 hover:text-[#F8FAFC] disabled:opacity-50 text-xs font-medium text-[#CBD5E1] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{move.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        </div>

        {/* Right: Autonomous Production Pack Launcher (Legs) */}
        <div
          data-testid="director-pack-launcher"
          className="lg:col-span-5 lg:border-l lg:border-white/[0.07] lg:pl-6 space-y-3 min-w-0"
        >
          <div className="space-y-0.5">
            <h3 className="text-xs font-semibold text-[#F8FAFC] tracking-tight">
              One-Click Production Pack
            </h3>
            <p className="text-[11.5px] text-[#94A3B8] leading-snug">
              Generates a personalized 4-beat script and schedules Film, Edit, and Post blocks across the next 3 days.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executeProductionPack();
            }}
            className="space-y-3"
          >
            <div>
              <label
                htmlFor="director-pack-topic-input"
                className="block text-[11px] font-medium text-[#CBD5E1] mb-1.5"
              >
                Video Topic or Hook Idea
              </label>
              <input
                ref={topicInputRef}
                id="director-pack-topic-input"
                data-testid="director-pack-topic-input"
                type="text"
                value={topicInput}
                onChange={(e) => {
                  setTopicInput(e.target.value);
                  if (selectedNoteId) setSelectedNoteId(null);
                  if (launchError) setLaunchError(null);
                }}
                placeholder="e.g. 3 framing mistakes costing half your watch time"
                className="w-full min-h-[44px] sm:min-h-[42px] px-3 py-2 rounded-lg bg-[#0B0E13] border border-white/[0.12] focus:border-[#8b5cf6] focus:outline-none text-base sm:text-[13px] text-[#F8FAFC] placeholder:text-[#64748B]"
              />
            </div>

            {activeNotes.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-[11px] text-[#94A3B8]">
                  Or pull from your saved notes:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeNotes.map((note) => {
                    const isPicked = selectedNoteId === note.id;
                    return (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => {
                          setTopicInput(note.title);
                          setSelectedNoteId(note.id);
                          setLaunchError(null);
                        }}
                        className={`min-h-[34px] max-w-full px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer truncate ${
                          isPicked
                            ? 'border-[#8b5cf6] bg-[#8b5cf6]/15 text-[#F8FAFC]'
                            : 'border-white/[0.1] bg-[#0B0E13] text-[#CBD5E1] hover:border-white/[0.22]'
                        }`}
                      >
                        {note.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Format Segmented Control */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-[#CBD5E1]">
                Format
              </span>
              <div
                role="radiogroup"
                aria-label="Production pack format"
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0B0E13] border border-white/[0.07]"
              >
                {PACK_FORMAT_OPTIONS.map((opt) => {
                  const active = selectedFormat === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`director-format-${opt.id}`}
                      onClick={() => setSelectedFormat(opt.id)}
                      className={`min-h-[40px] sm:min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap text-center ${
                        active
                          ? 'bg-white/[0.1] text-[#F8FAFC]'
                          : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {opt.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {launchError && (
              <p className="text-xs text-rose-300" role="alert">
                {launchError}
              </p>
            )}

            <button
              type="submit"
              data-testid="director-launch-pack-btn"
              disabled={isLaunchingPack}
              className="w-full min-h-[42px] px-4 py-2 inline-flex items-center justify-center gap-2 rounded-lg bg-[#8b5cf6] hover:bg-[#a78bfa] disabled:opacity-60 text-xs sm:text-[13px] font-semibold text-[#0B0E13] transition-colors cursor-pointer whitespace-nowrap"
            >
              {isLaunchingPack ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Building Pack…</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Launch Production Pack</span>
                </>
              )}
            </button>
          </form>

          {/* Execution Receipt */}
          {lastReceipt && (
            <div
              data-testid="director-pack-receipt"
              role="status"
              className="border-t border-white/[0.08] pt-3 space-y-2"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Pack Live: {lastReceipt.scriptTitle}</span>
              </div>
              <ul className="space-y-1 text-[11.5px] text-[#94A3B8]">
                {lastReceipt.receipts.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="director-receipt-open-script-btn"
                  onClick={() => onOpenScript(lastReceipt.scriptId)}
                  className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] hover:border-[#8b5cf6]/60 text-xs font-medium text-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
                  <span>Open Script</span>
                </button>
                <button
                  type="button"
                  data-testid="director-receipt-film-btn"
                  onClick={() => onStartFilmingScript(lastReceipt.scriptId)}
                  className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Video className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                  <span>Start Filming</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
