import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';

export interface DnaTransitionBridgeProps {
  nicheLabel?: string;
  onComplete: () => void;
  /** Crisp handoff duration in milliseconds (default <= 500ms). */
  durationMs?: number;
}

/**
 * Ultra-brief post-onboarding handoff fade (<= 500ms) into VideoRadar.
 */
export const DnaTransitionBridge: React.FC<DnaTransitionBridgeProps> = ({
  nicheLabel = 'your niche',
  onComplete,
  durationMs = 400,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const safeDuration = Math.min(Math.max(durationMs, 150), 500);
    const fadeStart = Math.max(100, safeDuration - 160);
    const fadeTimer = window.setTimeout(() => setFadingOut(true), fadeStart);
    const doneTimer = window.setTimeout(() => onComplete(), safeDuration);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [durationMs, onComplete]);

  return (
    <div
      data-testid="dna-transition-bridge"
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-[200] flex items-center justify-center bg-[#0B0D10]/95 backdrop-blur-sm px-6 transition-opacity duration-200 ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="max-w-sm w-full rounded-2xl border border-white/[0.1] bg-[#111419] p-6 text-center space-y-3 shadow-[0_24px_80px_rgba(0,0,0,0.7)]">
        <div className="mx-auto w-10 h-10 rounded-xl bg-[#38bdf8]/15 border border-[#38bdf8]/40 flex items-center justify-center">
          <Sparkles className="w-5 h-5 text-[#8b5cf6]" aria-hidden="true" />
        </div>
        <h2 className="font-display text-lg font-semibold text-[#F8FAFC] tracking-tight">{t('workspace:dnaBridge.openingVideoradarFor')}{nicheLabel}
        </h2>
        <p className="text-xs text-[#A1A1AA]">{t('workspace:dnaBridge.pickAnyViralOutlierTo')}</p>
      </div>
    </div>
  );
};
