import React from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import type { InspirationAnalysisResult } from '../utils/creatorNervousSystem';
import { useLanguage, useRequireNamespace, translateFromActiveLanguage } from '../i18n/LanguageContext';

export interface StudioInspirationStatus {
  requestId: string;
  phase: 'analyzing' | 'ready' | 'error';
  stepIndex: 0 | 1 | 2;
  reelTitle: string;
  creatorHandle: string;
  thumbnailUrl?: string;
  analysis?: InspirationAnalysisResult | null;
  errorMessage?: string | null;
}

const PHASE_LABELS: [string, string, string] = [
  'workspace:analyzingBadge.phase1',
  'workspace:analyzingBadge.phase2',
  'workspace:analyzingBadge.phase3',
];

const PHASE_PROGRESS: [number, number, number] = [34, 68, 92];

export const CircularProgressRing: React.FC<{
  progress?: number;
  size?: number;
  strokeWidth?: number;
  className?: string;
}> = ({ progress = 68, size = 28, strokeWidth = 2.5, className = '' }) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(8, Math.min(100, progress));
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="rgba(255,255,255,0.12)"
        strokeWidth={strokeWidth}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="#38bdf8"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        className="origin-center -rotate-90 transition-[stroke-dashoffset] duration-500 ease-out"
      />
    </svg>
  );
};

export const InspirationAnalyzingBanner: React.FC<{
  status: StudioInspirationStatus;
  onRetry?: () => void;
}> = ({ status, onRetry }) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const handle = status.creatorHandle
    ? status.creatorHandle.startsWith('@')
      ? status.creatorHandle
      : `@${status.creatorHandle}`
    : t('workspace:analyzingBadge.referenceCreator');

  if (status.phase === 'analyzing') {
    const pct = PHASE_PROGRESS[status.stepIndex] ?? 64;
    const label = t(PHASE_LABELS[status.stepIndex] ?? PHASE_LABELS[0]);
    return (
      <div
        data-testid="studio-inspiration-analyzing-banner"
        role="status"
        aria-live="polite"
        className="mx-3 mt-2.5 mb-1 rounded-xl border border-[#38bdf8]/35 bg-[#12161C] px-3 py-2.5 flex items-center gap-3 min-w-0"
      >
        <div className="relative flex items-center justify-center shrink-0">
          <CircularProgressRing progress={pct} size={34} strokeWidth={2.75} className="animate-spin [animation-duration:3s]" />
          <span className="absolute text-[9px] font-mono font-semibold text-[#38bdf8] tabular-nums">
            {pct}%
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-semibold text-[#F3F5F7] truncate">
              {label}
            </span>
          </div>
          <div className="text-[11px] text-[#8D99A6] truncate mt-0.5">
            {handle} · {status.reelTitle}
          </div>
        </div>
      </div>
    );
  }

  if (status.phase === 'error') {
    return (
      <div
        data-testid="studio-inspiration-error-banner"
        className="mx-3 mt-2.5 mb-1 rounded-xl border border-sky-500/35 bg-[#151310] px-3 py-2.5 flex items-center justify-between gap-2.5 min-w-0"
      >
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-sky-200 truncate">{t('workspace:analyzingBadge.rawReferenceWiredAnalysisPaused')}</div>
          <div className="text-[11px] text-zinc-400 truncate mt-0.5">
            {handle}{t('workspace:analyzingBadge.ampCreatorDnaArePinned')}</div>
        </div>
        {onRetry && (
          <button
            type="button"
            data-testid="studio-retry-inspiration-analysis-btn"
            onClick={onRetry}
            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#38bdf8]/45 bg-[#38bdf8]/12 hover:bg-[#38bdf8]/20 text-[11px] font-semibold text-[#38bdf8] cursor-pointer transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{t('workspace:analyzingBadge.retryAnalysis')}</span>
          </button>
        )}
      </div>
    );
  }

  if (status.phase === 'ready' && status.analysis) {
    return (
      <div
        data-testid="studio-inspiration-ready-banner"
        className="mx-3 mt-2.5 mb-1 rounded-xl border border-white/[0.08] bg-[#12161C]/90 px-3 py-2 flex items-center justify-between gap-2 min-w-0"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" />
          <span className="text-[11px] font-medium text-zinc-300 truncate">{t('workspace:analyzingBadge.formatLocked')}{' '}
            <span className="font-semibold text-[#F3F5F7]">{status.analysis.formatLabel}</span>
          </span>
        </div>
        <span className="shrink-0 px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] text-[10px] font-mono text-zinc-300 whitespace-nowrap">
          {status.analysis.hasSpokenDialogue ? t('workspace:analyzingBadge.spoken') : t('workspace:analyzingBadge.visualOrText')}
        </span>
      </div>
    );
  }

  return null;
};
