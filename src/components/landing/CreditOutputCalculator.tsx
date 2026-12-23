import React, { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  CREDIT_CALCULATOR_PRESETS,
  recommendPlanForMonthlyReels,
} from '../../utils/landingProofData';
import {
  PUBLIC_TOOL_CREDIT_COSTS,
  type PublicPlanTier,
} from '../../utils/publicPricingCatalog';

interface CreditOutputCalculatorProps {
  onSelectRecommendedPlan: (tier: PublicPlanTier) => void;
}

export const CreditOutputCalculator: React.FC<CreditOutputCalculatorProps> = ({
  onSelectRecommendedPlan,
}) => {
  const { t } = useLanguage();
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    CREDIT_CALCULATOR_PRESETS[1].id
  );

  const activePreset =
    CREDIT_CALCULATOR_PRESETS.find((preset) => preset.id === selectedPresetId) ??
    CREDIT_CALCULATOR_PRESETS[1];
  const recommendation = recommendPlanForMonthlyReels(activePreset.reelsPerMonth);

  return (
    <div
      data-testid="credit-output-calculator"
      className="rounded-xl border border-white/[0.08] bg-[#11151B] p-3.5 sm:p-4 mb-4"
    >
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0">
          <div className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
            {t('public.landing.proof.calculator.eyebrow')}
          </div>
          <p className="mt-0.5 text-xs sm:text-sm text-zinc-300">
            {t('public.landing.proof.calculator.subtitle')}
          </p>
        </div>

        {/* 4 Volume Presets */}
        <div
          role="group"
          aria-label={t('public.landing.proof.calculator.volumeAria')}
          className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2 shrink-0"
        >
          {CREDIT_CALCULATOR_PRESETS.map((preset) => {
            const active = preset.id === activePreset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`credit-preset-${preset.id}`}
                aria-pressed={active}
                onClick={() => setSelectedPresetId(preset.id)}
                className={`min-h-[44px] rounded-lg border px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#38bdf8] bg-[#38bdf8]/15 text-[#7dd3fc]'
                    : 'border-white/[0.08] bg-[#161B23] text-zinc-300 hover:border-white/20 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Math Output */}
      <div className="mt-3 grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-2.5 sm:gap-3 items-center rounded-lg border border-white/[0.07] bg-[#161B23]/85 p-3 sm:p-3.5">
        <div>
          <div className="font-mono text-[11px] text-zinc-400">
            {t('public.landing.proof.calculator.adaptMath', {
              base: PUBLIC_TOOL_CREDIT_COSTS.expressAdapt,
              offset: recommendation.offsetCreditsPerReel,
            })}
          </div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-mono text-lg font-bold text-white">
              {t('public.landing.proof.calculator.crPerMonth', {
                credits: recommendation.baseCreditsNeeded,
              })}
            </span>
            <span className="text-xs text-zinc-400">
              {t('public.landing.proof.calculator.forPreset', { label: activePreset.label })}
            </span>
          </div>
          <div className="mt-0.5 text-[11.5px] text-[#34D399]">
            {t('public.landing.proof.calculator.freeTools')}
          </div>
        </div>

        <div className="border-t md:border-t-0 md:border-l border-white/[0.08] pt-2.5 md:pt-0 md:pl-4">
          <div className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            {t('public.landing.proof.calculator.cheapestPlan')}
          </div>
          <div className="mt-0.5 text-xs sm:text-sm font-bold text-white">
            {recommendation.planName} — {recommendation.allowanceSummary}
          </div>
          <p className="mt-0.5 text-[11.5px] text-zinc-400 leading-snug">{recommendation.headroomNote}</p>
        </div>

        <div>
          <button
            type="button"
            data-testid="credit-calculator-cta"
            onClick={() => onSelectRecommendedPlan(recommendation.recommendedTier)}
            className="w-full md:w-auto min-h-[44px] rounded-lg bg-[#38bdf8] px-4 py-2 text-xs sm:text-sm font-bold text-[#090B0E] hover:bg-[#38bdf8] transition-colors whitespace-nowrap"
          >
            {t('public.landing.proof.calculator.startWithPlan', {
              plan: recommendation.planName,
            })}
          </button>
        </div>
      </div>
    </div>
  );
};
