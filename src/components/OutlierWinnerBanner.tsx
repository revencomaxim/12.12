import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileText,
  Film,
  HelpCircle,
  Play,
  Sparkles,
} from 'lucide-react';
import type { PulseOutlierInsight } from '../utils/copilotAgentUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface OutlierWinnerBannerProps {
  insight: PulseOutlierInsight;
  compact?: boolean;
  testId?: string;
  actionButtonTestId?: string;
  onPlayVideo?: () => void;
  onDissect?: (insight: PulseOutlierInsight) => void;
}

export const OutlierWinnerBanner: React.FC<OutlierWinnerBannerProps> = ({
  insight,
  compact = false,
  testId = 'pulse-outlier-next-move-banner',
  actionButtonTestId = 'pulse-outlier-action-btn',
  onPlayVideo,
  onDissect,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [imgError, setImgError] = useState(false);
  const isWinner = insight.kind === 'winner';
  const showThumb = Boolean(insight.thumbnailUrl && !imgError);
  const hasPermalink = Boolean(insight.permalink);

  const contextBadgeConfig = (() => {
    switch (insight.context.status) {
      case 'script_linked':
        return {
          label: t('explore:outlierBanner.scriptLinked'),
          icon: FileText,
          className: 'bg-[#0C2620] text-[#6EE7B7] border-[#34D399]/35',
          title: t('explore:outlierBanner.scriptLinkedTitle'),
        };
      case 'video_analyzed':
        return {
          label: t('explore:outlierBanner.videoAnalyzed'),
          icon: Film,
          className: 'bg-[#0C2229] text-[#7DE3ED] border-[#2BB3C0]/40',
          title: t('explore:outlierBanner.videoAnalyzedTitle'),
        };
      case 'summary_attached':
        return {
          label: t('explore:outlierBanner.summaryAttached'),
          icon: CheckCircle2,
          className: 'bg-[#0C2620] text-[#6EE7B7] border-[#34D399]/35',
          title: t('explore:outlierBanner.summaryAttachedTitle'),
        };
      case 'caption_ready':
        return {
          label: t('explore:outlierBanner.captionReady'),
          icon: CheckCircle2,
          className: 'bg-[#122027] text-[#B8CCD6] border-[#2A3F4B]',
          title: t('explore:outlierBanner.captionReadyTitle'),
        };
      case 'needs_context':
      default:
        return {
          label: t('explore:outlierBanner.needsContext'),
          icon: HelpCircle,
          className: 'bg-[#261B0D] text-[#7dd3fc] border-[#38bdf8]/40',
          title: t('explore:outlierBanner.needsContextTitle'),
        };
    }
  })();

  const ContextIcon = contextBadgeConfig.icon;

  const thumbnailContent = (
    <div
      className={`relative shrink-0 ${
        compact ? 'w-10 h-[70px]' : 'w-12 h-[84px]'
      } rounded-lg overflow-hidden border ${
        isWinner
          ? 'border-[#34D399]/35 bg-[#091210]'
          : 'border-[#38bdf8]/35 bg-[#150E08]'
      } flex items-center justify-center group`}
    >
      {showThumb ? (
        <>
          <img
            src={insight.thumbnailUrl}
            alt={insight.displayTitle}
            loading="lazy"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent flex items-center justify-center">
            <span className="w-6 h-6 rounded-full bg-black/60 border border-white/25 flex items-center justify-center text-white/90 group-hover:bg-black/80 transition-colors">
              <Play className="w-3 h-3 fill-current ml-0.5" aria-hidden="true" />
            </span>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center gap-1 text-[#7D939E] group-hover:text-[#D7E2E7] transition-colors">
          <span className="w-7 h-7 rounded-full bg-[#132028] border border-[#24353F] flex items-center justify-center">
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" aria-hidden="true" />
          </span>
        </div>
      )}
    </div>
  );

  return (
    <div
      data-testid={testId}
      className={`rounded-xl border ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
      } flex flex-col md:flex-row md:items-center justify-between gap-3.5 ${
        isWinner
          ? 'border-[#34D399]/40 bg-[#0A1814]'
          : 'border-[#38bdf8]/40 bg-[#18110A]'
      }`}
    >
      {/* Left side: 9:16 Thumbnail + Natural Title + Metadata & Context Badge */}
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        {onPlayVideo ? (
          <button
            type="button"
            onClick={onPlayVideo}
            data-testid="pulse-outlier-play-btn"
            title={t('explore:outlierWinnerBanner.playReelInYoutumaxHdPlayer')}
            aria-label={t('explore:auto.playReel', { v1: insight.displayTitle })}
            className="shrink-0 focus:outline-none focus:ring-2 focus:ring-[#34D399]/60 rounded-lg cursor-pointer"
          >
            {thumbnailContent}
          </button>
        ) : hasPermalink ? (
          <a
            href={insight.permalink}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pulse-outlier-thumb-link"
            title={t('explore:outlierWinnerBanner.openReelOnInstagram')}
            aria-label={t('explore:auto.openReel', { v1: insight.displayTitle })}
            className="shrink-0 focus:outline-none focus:ring-2 focus:ring-[#34D399]/60 rounded-lg"
          >
            {thumbnailContent}
          </a>
        ) : (
          thumbnailContent
        )}

        <div className="min-w-0 flex-1 space-y-1">
          {/* Eyebrow badge */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider ${
                isWinner ? 'text-[#34D399]' : 'text-[#38bdf8]'
              }`}
            >
              <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
              {isWinner ? 'OUTLIER WINNER DETECTED' : 'RETENTION DROP DETECTED'}
            </span>
          </div>

          {/* Natural-case human-readable title (NO uppercase CSS) */}
          <h3
            data-testid="pulse-outlier-title"
            className={`${
              compact ? 'text-sm' : 'text-sm sm:text-[15px]'
            } font-semibold text-[#F1F5F6] leading-snug line-clamp-2`}
          >
            {insight.displayTitle}
          </h3>

          {/* Metadata row: [Posted Date] · [Views] ([X]x median) + Context Readiness Badge */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#A2B6C0]">
            <span data-testid="pulse-outlier-meta" className="tabular-nums">
              {insight.postedDate ? `${insight.postedDate} · ` : ''}
              {insight.metricLabel}
            </span>
            <span
              data-testid="pulse-outlier-context-badge"
              title={contextBadgeConfig.title}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap ${contextBadgeConfig.className}`}
            >
              <ContextIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{contextBadgeConfig.label}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Right side actions: Secondary Open Reel + Primary Dissect Winner */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 md:self-center">
        {hasPermalink && (
          <a
            href={insight.permalink}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pulse-outlier-open-reel-btn"
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#D7E2E7] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] hover:text-white transition-colors whitespace-nowrap"
          >
            <span>{t('explore:outlierWinnerBanner.openReel')}</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </a>
        )}

        {onDissect && (
          <button
            type="button"
            data-testid={actionButtonTestId}
            onClick={() => onDissect(insight)}
            className={`min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              isWinner
                ? 'bg-[#34D399]/18 border border-[#34D399]/55 text-[#6EE7B7] hover:bg-[#34D399]/28'
                : 'bg-[#38bdf8]/18 border border-[#38bdf8]/55 text-[#7dd3fc] hover:bg-[#38bdf8]/28'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{insight.chip.label}</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};
