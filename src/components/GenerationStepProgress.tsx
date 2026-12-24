import React, { useEffect, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Loader2, Sparkles } from 'lucide-react';
import {
  GENERATION_LONG_WAIT_THRESHOLD_MS,
  computeGenerationProgressPct,
  computeGenerationStepIndexFromProgress,
  formatGenerationElapsed,
  getGenerationFlowConfig,
  type GenerationFlowKind,
} from '../utils/generationStepsModel';

export interface GenerationStepProgressProps {
  flow: GenerationFlowKind;
  active: boolean;
  variant?: 'panel' | 'compact';
  /** Optional subtitle shown under the headline (e.g., chosen concept title) */
  subtitle?: string;
  /** Optional context badge (e.g., difficulty tier like "Advanced") */
  badgeText?: string;
  className?: string;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const GenerationStepProgress: React.FC<GenerationStepProgressProps> = ({
  flow,
  active,
  variant = 'panel',
  subtitle,
  badgeText,
  className = '',
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const prefersReducedMotion = useReducedMotion();
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!active) {
      setElapsedMs(0);
      return;
    }
    const startedAt = Date.now();
    setElapsedMs(0);
    const intervalId = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 150);
    return () => window.clearInterval(intervalId);
  }, [active, flow]);

  const config = getGenerationFlowConfig(flow, t);
  const effectiveLongWaitThresholdMs =
    config.longWaitThresholdMs ?? GENERATION_LONG_WAIT_THRESHOLD_MS;
  const progressPct = computeGenerationProgressPct(elapsedMs, config.estimatedTotalMs);
  const activeStepIndex = computeGenerationStepIndexFromProgress(
    progressPct,
    config.steps,
    elapsedMs,
    effectiveLongWaitThresholdMs
  );
  const activeStep = config.steps[activeStepIndex] || config.steps[0];
  const isLongWait = elapsedMs > effectiveLongWaitThresholdMs;
  const visualBarWidthPct = Math.max(progressPct, 3);
  const isTeal = config.accent === 'teal';

  if (variant === 'compact') {
    return (
      <AnimatePresence initial={false}>
        {active && (
          <motion.div
            key={`compact-${flow}`}
            role="status"
            aria-live="polite"
            data-testid={`generation-step-progress-${flow}`}
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.99 }}
            transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
            className={`rounded-xl border border-[#38bdf8]/35 bg-[#0C1217] px-3 py-2.5 space-y-2.5 overflow-hidden ${className}`}
          >
            {/* Header row */}
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-5 h-5 rounded-md bg-[#38bdf8]/15 border border-[#38bdf8]/40 flex items-center justify-center shrink-0">
                  <Loader2 className="w-3 h-3 animate-spin text-[#7dd3fc]" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <motion.div
                    key={activeStep.id}
                    initial={prefersReducedMotion ? false : { opacity: 0.35, y: 2 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                    className="text-xs font-semibold text-[#F1F5F6] truncate"
                  >
                    {activeStep.label}
                  </motion.div>
                </div>
              </div>
              <span className="font-mono text-[10px] text-[#94A8B4] tabular-nums shrink-0">
                {t('studio:generationProgress.step')}{' '}{activeStepIndex + 1}/{config.steps.length} · {formatGenerationElapsed(elapsedMs)}
              </span>
            </div>

            {/* Smooth Progress Track */}
            <div className="h-1.5 w-full rounded-full bg-[#152028] overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-[#38bdf8] via-[#7dd3fc] to-[#2BB3C0]"
                initial={{ width: '3%' }}
                animate={{ width: `${visualBarWidthPct}%` }}
                transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
              />
            </div>

            {/* Compact Multi-Step Nodes */}
            <div className="grid grid-cols-3 gap-1.5">
              {config.steps.map((step, idx) => {
                const isDone = idx < activeStepIndex;
                const isCurrent = idx === activeStepIndex;
                return (
                  <div
                    key={step.id}
                    data-step-state={isDone ? 'done' : isCurrent ? 'active' : 'pending'}
                    className={`flex items-center gap-1.5 rounded-lg px-2 py-1 border text-[10.5px] transition-colors min-w-0 ${
                      isDone
                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-300'
                        : isCurrent
                          ? 'bg-[#38bdf8]/12 border-[#38bdf8]/50 text-[#7dd3fc]'
                          : 'bg-[#090E12] border-white/[0.06] text-[#6A7F8B]'
                    }`}
                  >
                    <span className="shrink-0">
                      {isDone ? (
                        <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                      ) : isCurrent ? (
                        <span className="block w-1.5 h-1.5 rounded-full bg-[#38bdf8] animate-pulse" />
                      ) : (
                        <span className="block w-1.5 h-1.5 rounded-full bg-[#3A4D58]" />
                      )}
                    </span>
                    <span className="truncate font-medium">{step.label}</span>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence initial={false}>
      {active && (
        <motion.div
          key={`panel-${flow}`}
          role="status"
          aria-live="polite"
          data-testid={`generation-step-progress-${flow}`}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.99 }}
          transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
          className={`relative rounded-xl border p-3.5 space-y-2.5 overflow-hidden ${
            isTeal
              ? 'border-[#2BB3C0]/35 bg-[#0A1318]'
              : 'border-[#38bdf8]/40 bg-[#110F0B]'
          } ${className}`}
        >
          {/* Header Row */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${
                  isTeal
                    ? 'bg-[#2BB3C0]/15 border-[#2BB3C0]/45 text-[#7DE3ED]'
                    : 'bg-[#38bdf8]/15 border-[#38bdf8]/45 text-[#7dd3fc]'
                }`}
              >
                <Sparkles className="w-4 h-4 animate-pulse" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-bold text-[#F1F5F6] leading-snug">
                    {config.headline}
                  </h4>
                  {badgeText && (
                    <span className="font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded border border-white/[0.12] bg-white/[0.04] text-[#CBD5E1]">
                      {badgeText}
                    </span>
                  )}
                </div>
                {subtitle && (
                  <p className="text-xs text-[#9AB0BC] truncate">
                    {t('studio:generationProgress.developing')}{' '}<span className="text-[#E2EBEE] font-medium">{subtitle}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
              <span className={isTeal ? 'text-[#7DE3ED] font-semibold' : 'text-[#7dd3fc] font-semibold'}>
                {t('studio:generationProgress.step')}{' '}{activeStepIndex + 1}{' '}{t('studio:generationProgress.of')}{' '}{config.steps.length}
              </span>
              <span className="text-[#5F7480]">·</span>
              <span className="text-[#94A8B4]">{progressPct}%</span>
              <span className="text-[#5F7480]">·</span>
              <span className="text-[#8CA0AB]">{formatGenerationElapsed(elapsedMs)}</span>
            </div>
          </div>

          {/* Animated Progress Bar */}
          <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
            <motion.div
              className={`h-full rounded-full ${
                isTeal
                  ? 'bg-gradient-to-r from-[#2BB3C0] via-[#6EE7F0] to-[#34D399]'
                  : 'bg-gradient-to-r from-[#38bdf8] via-[#7dd3fc] to-[#2BB3C0]'
              }`}
              initial={{ width: '3%' }}
              animate={{ width: `${visualBarWidthPct}%` }}
              transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
            />
          </div>

          {/* Ordered Multi-Step Checklist */}
          <ol className="space-y-1">
            {config.steps.map((step, idx) => {
              const isDone = idx < activeStepIndex;
              const isCurrent = idx === activeStepIndex;
              const isFinalStep = idx === config.steps.length - 1;
              const activeDetailText =
                isCurrent && isFinalStep && isLongWait
                  ? step.longWaitDetail || 'Finalizing hooks & quality check...'
                  : step.detail;

              return (
                <motion.li
                  key={step.id}
                  data-step-state={isDone ? 'done' : isCurrent ? 'active' : 'pending'}
                  layout={!prefersReducedMotion}
                  transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
                  className={`flex items-start gap-2.5 rounded-lg px-2.5 py-1.5 border transition-colors ${
                    isCurrent
                      ? isTeal
                        ? 'bg-[#0F1E26] border-[#2BB3C0]/45'
                        : 'bg-[#19150E] border-[#38bdf8]/45'
                      : isDone
                        ? 'bg-emerald-500/[0.06] border-emerald-400/20'
                        : 'bg-transparent border-transparent opacity-60'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 text-[10px] font-mono font-bold transition-colors ${
                      isDone
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                        : isCurrent
                          ? isTeal
                            ? 'bg-[#2BB3C0]/20 border-[#2BB3C0] text-[#7DE3ED]'
                            : 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                          : 'bg-[#0D151B] border-[#24343F] text-[#667C88]'
                    }`}
                  >
                    {isDone ? (
                      <Check className="w-3 h-3 stroke-[2.75]" aria-hidden="true" />
                    ) : isCurrent ? (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <span>{idx + 1}</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-semibold leading-snug ${
                        isCurrent
                          ? 'text-[#F8FAFC]'
                          : isDone
                            ? 'text-[#B8CCD6]'
                            : 'text-[#748B97]'
                      }`}
                    >
                      {step.label}
                    </div>
                    <AnimatePresence initial={false}>
                      {isCurrent && (
                        <motion.p
                          key={`detail-${step.id}`}
                          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                          transition={{ duration: 0.22 }}
                          className="text-[11px] text-[#9BB1BD] leading-relaxed mt-0.5 overflow-hidden"
                        >
                          {activeDetailText}
                        </motion.p>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.li>
              );
            })}
          </ol>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default GenerationStepProgress;
