import React, { useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, Clapperboard, Sparkles } from 'lucide-react';
import {
  buildSevenDayFullCalendarPreview,
  saveLandingPlanSeed,
} from '../../utils/onboardingSevenDayPlan';

interface QuickNicheChoice {
  presetId: string;
  label: string;
  niche: string;
}

const LANDING_NICHE_CHOICES: readonly QuickNicheChoice[] = [
  { presetId: 'filmmaking', label: 'Filmmaking & Video', niche: 'Filmmaking & Video' },
  { presetId: 'fitness', label: 'Fitness & Nutrition', niche: 'Fitness & Nutrition' },
  { presetId: 'business', label: 'Business & Marketing', niche: 'Business & Marketing' },
  { presetId: 'tech-ai', label: 'AI & Tech', niche: 'AI & Tech' },
  { presetId: 'cooking', label: 'Cooking & Food', niche: 'Cooking & Food' },
  { presetId: 'finance', label: 'Personal Finance', niche: 'Personal Finance' },
];

export interface LandingSevenDayPreviewProps {
  isAuthenticated?: boolean;
  onLaunchPlan: () => void;
  onEnterGuestMode?: () => Promise<void> | void;
}

export const LandingSevenDayPreview: React.FC<LandingSevenDayPreviewProps> = ({
  isAuthenticated = false,
  onLaunchPlan,
  onEnterGuestMode,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('filmmaking');
  const [customNiche, setCustomNiche] = useState<string>('');
  const [activeDayIdx, setActiveDayIdx] = useState<number>(0);

  const activeChoice = useMemo(
    () =>
      LANDING_NICHE_CHOICES.find((c) => c.presetId === selectedPresetId) ||
      LANDING_NICHE_CHOICES[0],
    [selectedPresetId]
  );

  const effectiveNiche = customNiche.trim() || activeChoice.niche;

  const preview = useMemo(
    () => buildSevenDayFullCalendarPreview(effectiveNiche),
    [effectiveNiche]
  );

  const selectedDay = preview.days[activeDayIdx] || preview.days[0];

  const persistSeed = () => {
    saveLandingPlanSeed({
      presetId: customNiche.trim() ? undefined : activeChoice.presetId,
      niche: effectiveNiche,
    });
  };

  return (
    <div
      data-testid="landing-7day-builder"
      className="mx-auto mt-12 max-w-5xl rounded-2xl border border-white/[0.1] bg-[#10141B]/95 p-4 text-left shadow-[0_24px_80px_-24px_rgba(0,0,0,0.85)] sm:p-6"
    >
      {/* Top Bar */}
      <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E89D3C]">
            <CalendarDays className="h-3.5 w-3.5 shrink-0" />
            <span>Interactive 60-Second Preview · 7-Day Posting Plan</span>
          </div>
          <h2 className="mt-1 text-base font-semibold text-[#F8FAFC] sm:text-lg">
            Pick your niche to generate your week and Day 1 shoot-ready hook
          </h2>
        </div>

        <div className="w-full lg:w-64">
          <label htmlFor="landing-custom-niche" className="sr-only">
            Or type any custom niche
          </label>
          <input
            id="landing-custom-niche"
            data-testid="landing-7day-niche-input"
            type="text"
            value={customNiche}
            onChange={(e) => {
              setCustomNiche(e.target.value);
              setActiveDayIdx(0);
            }}
            placeholder="Or type any niche (e.g. Architecture)..."
            className="min-h-[42px] w-full rounded-lg border border-white/[0.12] bg-[#090C11] px-3 py-2 text-xs text-[#F8FAFC] placeholder-[#64748B] outline-none transition focus:border-[#E89D3C]"
          />
        </div>
      </div>

      {/* Niche Switcher */}
      <div className="mt-4 flex flex-wrap gap-2">
        {LANDING_NICHE_CHOICES.map((choice) => {
          const isSelected = !customNiche.trim() && selectedPresetId === choice.presetId;
          return (
            <button
              key={choice.presetId}
              type="button"
              data-testid={`landing-niche-${choice.presetId}`}
              aria-pressed={isSelected}
              onClick={() => {
                setCustomNiche('');
                setSelectedPresetId(choice.presetId);
                setActiveDayIdx(0);
              }}
              className={`min-h-[38px] cursor-pointer whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                isSelected
                  ? 'border-[#E89D3C] bg-[#E89D3C]/15 text-[#F8FAFC]'
                  : 'border-white/[0.08] bg-[#0B0E14] text-[#94A3B8] hover:border-white/[0.2] hover:text-[#F8FAFC]'
              }`}
            >
              {choice.label}
            </button>
          );
        })}
      </div>

      {/* 7-Day Interactive Strip (Desktop 7-col / Mobile 2-col or clean grid) */}
      <div
        data-testid="landing-7day-grid"
        className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7"
      >
        {preview.days.map((day) => {
          const isSelected = day.dayIndex === activeDayIdx;
          const isPost = day.kind === 'post';
          return (
            <button
              key={day.dayShort}
              type="button"
              onClick={() => setActiveDayIdx(day.dayIndex)}
              className={`flex min-h-[96px] cursor-pointer flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                isSelected
                  ? 'border-[#E89D3C] bg-[#181510]'
                  : isPost
                    ? 'border-white/[0.1] bg-[#0C1016] hover:border-[#E89D3C]/45'
                    : 'border-white/[0.06] bg-[#090C11]/70 hover:border-white/[0.14]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#94A3B8] tabular-nums">
                  {day.dayShort}
                </span>
                <span
                  className={`font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] ${
                    isPost ? 'text-[#E89D3C]' : 'text-[#64748B]'
                  }`}
                >
                  {isPost ? 'POST' : 'PREP'}
                </span>
              </div>
              <div className="mt-2">
                <div className="text-[11px] font-semibold leading-snug text-[#F8FAFC] line-clamp-2">
                  {day.pillar}
                </div>
                <div className="mt-1 text-[10px] leading-tight text-[#8DA2AF] line-clamp-2">
                  {day.title}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Day & Day 1 Shoot-Ready Hook Detail + Conversion CTA */}
      <div className="mt-5 grid grid-cols-1 gap-4 rounded-xl border border-white/[0.08] bg-[#090C11] p-4 lg:grid-cols-12 lg:items-center">
        <div className="min-w-0 space-y-2 lg:col-span-8">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-medium text-[#94A3B8]">
            <span className="font-mono font-semibold uppercase tracking-[0.1em] text-[#E89D3C]">
              {selectedDay.dayShort} · {selectedDay.kind === 'post' ? 'Shoot-Ready Post' : 'Studio Workflow'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{preview.nicheLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{selectedDay.formatLabel}</span>
          </div>

          <p className="text-sm font-semibold text-[#F8FAFC] sm:text-base">
            {selectedDay.title}
          </p>

          <div className="flex items-start gap-2 rounded-lg border border-white/[0.06] bg-[#10141B] px-3 py-2 text-xs leading-relaxed text-[#CBD5E1]">
            <Clapperboard className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E89D3C]" />
            <span>
              <strong className="font-medium text-[#F8FAFC]">0:00–0:04 Spoken Hook:</strong>{' '}
              &ldquo;{selectedDay.spokenHook || preview.dayOneConcept.spokenHook}&rdquo;
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2 lg:col-span-4">
          <button
            type="button"
            data-testid="landing-7day-launch-btn"
            onClick={() => {
              persistSeed();
              onLaunchPlan();
            }}
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#E89D3C] px-4 py-2.5 text-xs font-semibold text-[#0B0D10] shadow-[0_0_24px_-6px_rgba(232,157,60,0.6)] transition hover:bg-[#f2aa4c] active:scale-[0.98]"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">
              {isAuthenticated ? 'Open Plan in Workspace' : 'Launch My 7-Day Plan Free'}
            </span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          </button>

          {!isAuthenticated && onEnterGuestMode && (
            <button
              type="button"
              data-testid="landing-7day-sandbox-btn"
              onClick={() => {
                persistSeed();
                void onEnterGuestMode();
              }}
              className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center rounded-lg border border-white/[0.12] bg-[#11151D] px-4 py-2 text-xs font-medium text-[#E2E8F0] transition hover:border-[#E89D3C]/50 hover:text-white"
            >
              Try 30-Min Sandbox With This Plan
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
