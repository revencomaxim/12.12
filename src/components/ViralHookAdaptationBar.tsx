import React, { useEffect, useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, ChevronDown, Flame, Loader2, RefreshCw, Sparkles, Video } from 'lucide-react';
import type { ScriptBlueprint } from '../types/script';
import {
  buildAdaptedViralHookCandidates,
  extractSourceReelViralHook,
} from '../utils/reelToScriptExpressModel';
import { GenerationStepProgress } from './GenerationStepProgress';

export interface ViralHookAdaptationBarProps {
  script: ScriptBlueprint;
  nicheSummary?: string;
  isGeneratingHooks?: boolean;
  onApplyHookToBeatOne: (spokenHook: string, onScreenText?: string) => void;
  onRefreshHooksWithAi?: () => void;
  onStartFilmingMode?: () => void;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * Compact, collapsible Viral Hook Adaptation Lab rendered at the top of Script Studio.
 * Lets creators compare the source reel's original hook against 3 swappable viral hooks,
 * apply any hook to Beat 1 in a single tap, or launch Filming / Teleprompter immediately.
 */
export const ViralHookAdaptationBar: React.FC<ViralHookAdaptationBarProps> = ({
  script,
  nicheSummary,
  isGeneratingHooks = false,
  onApplyHookToBeatOne,
  onRefreshHooksWithAi,
  onStartFilmingMode,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const prefersReducedMotion = useReducedMotion();
  const referenceReel = script.creativeBrief?.referenceReel || null;
  const [expanded, setExpanded] = useState<boolean>(() => Boolean(referenceReel));
  const [justAppliedId, setJustAppliedId] = useState<string | null>(null);

  // Automatically expand the Hook Lab when fresh hooks are actively generating
  useEffect(() => {
    if (isGeneratingHooks) {
      setExpanded(true);
    }
  }, [isGeneratingHooks]);

  const sourceSummary = useMemo(
    () => (referenceReel ? extractSourceReelViralHook(referenceReel) : null),
    [referenceReel]
  );

  const hookOptions = useMemo(() => {
    if (Array.isArray(script.textHooks) && script.textHooks.length > 0) {
      return script.textHooks.slice(0, 3).map((h, idx) => ({
        id: h.id || `text-hook-${idx}`,
        label: h.label || h.style || `Hook ${idx + 1}`,
        spokenHook: h.text,
        onScreenText: h.text.length > 48 ? `${h.text.slice(0, 47).trimEnd()}…` : h.text,
      }));
    }
    if (referenceReel) {
      return buildAdaptedViralHookCandidates(
        referenceReel,
        { primaryNiche: nicheSummary || script.category || 'short-form video' },
        script.title
      ).map((h) => ({
        id: h.id,
        label: h.angleLabel,
        spokenHook: h.spokenHook,
        onScreenText: h.onScreenText,
      }));
    }
    return [];
  }, [script.textHooks, script.title, script.category, referenceReel, nicheSummary]);

  if (!referenceReel && hookOptions.length === 0 && !isGeneratingHooks) {
    return null;
  }

  const currentBeatOneSpoken = (script.timeline?.[0]?.spokenScript || '').trim();

  const handleApply = (opt: { id: string; spokenHook: string; onScreenText: string }) => {
    onApplyHookToBeatOne(opt.spokenHook, opt.onScreenText);
    setJustAppliedId(opt.id);
    window.setTimeout(() => {
      setJustAppliedId((curr) => (curr === opt.id ? null : curr));
    }, 1800);
  };

  return (
    <section
      data-testid="viral-hook-adaptation-lab"
      aria-label={t('studio:hookAdaptation.viralHookAdaptationLab')}
      className="rounded-xl border border-[#38bdf8]/30 bg-[#111419] overflow-hidden"
    >
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#0D1015]">
        <button
          type="button"
          data-testid="viral-hook-lab-toggle-btn"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
        >
          <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[#7dd3fc] shrink-0">
            <Flame className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('studio:hookAdaptation.viralHookLab')}</span>
          </span>
          {sourceSummary && (
            <span className="text-[11.5px] text-[#94A3B8] truncate">
              {t('studio:hookAdaptation.adaptedFrom')}{' '}<span className="text-[#E2E8F0] font-medium">@{sourceSummary.creatorHandle}</span>
              <span className="hidden sm:inline"> · {sourceSummary.viewsLabel}</span>
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#8D99A6] shrink-0 transition-transform duration-200 ${
              expanded ? 'rotate-180 text-[#38bdf8]' : ''
            }`}
          />
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {onRefreshHooksWithAi && (
            <button
              type="button"
              data-testid="viral-hook-lab-refresh-btn"
              disabled={isGeneratingHooks}
              onClick={onRefreshHooksWithAi}
              className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg border border-white/[0.10] bg-[#0B0D10] hover:border-[#38bdf8]/45 text-[11px] font-medium text-[#CBD5E1] hover:text-[#F8FAFC] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isGeneratingHooks ? (
                <Loader2 className="w-3 h-3 animate-spin text-[#38bdf8]" />
              ) : (
                <RefreshCw className="w-3 h-3 text-[#38bdf8]" />
              )}
              <span>{isGeneratingHooks ? t('studio:auto.generating') : t('studio:auto.newHooks')}</span>
            </button>
          )}
          {onStartFilmingMode && (
            <button
              type="button"
              data-testid="viral-hook-lab-film-btn"
              onClick={onStartFilmingMode}
              className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#0B0D10] text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <Video className="w-3 h-3" aria-hidden="true" />
              <span>{t('studio:hookAdaptation.filmNow')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Body: Source Hook Reference + Live Step Progress + 3 One-Tap Swappable Adapted Hooks */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="viral-hook-lab-body"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
            className="overflow-hidden border-t border-white/[0.06]"
          >
            <div className="p-3.5 space-y-3">
              {sourceSummary && (
                <div className="rounded-lg bg-[#0B0D10] border border-white/[0.07] px-3 py-2 text-[12px] text-[#CBD5E1] leading-snug">
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8D99A6] mr-2">
                    {t('studio:hookAdaptation.sourceHook')}
                  </span>
                  {t('studio:hookAdaptation.ldquo')}{sourceSummary.originalHook}{t('studio:hookAdaptation.rdquo')}
                </div>
              )}

              {/* Animated Step Progress During Hook Generation */}
              <GenerationStepProgress
                flow="viral_hooks"
                active={isGeneratingHooks}
                variant="compact"
              />

              {hookOptions.length > 0 && (
                <div
                  className={`grid grid-cols-1 md:grid-cols-3 gap-2 transition-opacity duration-200 ${
                    isGeneratingHooks ? 'opacity-45 pointer-events-none' : 'opacity-100'
                  }`}
                >
                  {hookOptions.map((opt, idx) => {
                    const isActive =
                      currentBeatOneSpoken.toLowerCase() === opt.spokenHook.trim().toLowerCase();
                    const isJustApplied = justAppliedId === opt.id;
                    return (
                      <motion.button
                        key={`${opt.id}-${opt.spokenHook.slice(0, 18)}`}
                        type="button"
                        data-testid={`viral-hook-swap-btn-${opt.id}`}
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.24,
                          delay: prefersReducedMotion ? 0 : idx * 0.05,
                          ease: EASE_OUT_EXPO,
                        }}
                        onClick={() => handleApply(opt)}
                        className={`text-left rounded-xl border p-2.5 transition-all cursor-pointer flex flex-col justify-between gap-2 min-h-[44px] ${
                          isActive || isJustApplied
                            ? 'bg-[#38bdf8]/12 border-[#38bdf8]/65'
                            : 'bg-[#0B0D10] border-white/[0.08] hover:border-[#38bdf8]/45'
                        }`}
                      >
                        <div className="space-y-1.5">
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#7dd3fc]">
                            {opt.label}
                          </div>
                          <p className="text-[12px] text-[#F8FAFC] leading-snug line-clamp-3">
                            {t('studio:hookAdaptation.ldquo')}{opt.spokenHook}{t('studio:hookAdaptation.rdquo')}
                          </p>
                        </div>
                        <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between gap-1.5">
                          {isActive || isJustApplied ? (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-300">
                              <Check className="w-3 h-3 shrink-0" />
                              <span>{t('studio:hookAdaptation.activeInBeat1')}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#94A3B8]">
                              <Sparkles className="w-3 h-3 text-[#8b5cf6] shrink-0" />
                              <span>{t('studio:hookAdaptation.useInBeat1')}</span>
                            </span>
                          )}
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};

export default ViralHookAdaptationBar;
