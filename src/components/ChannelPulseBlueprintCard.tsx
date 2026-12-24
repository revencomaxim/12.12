import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlignLeft,
  ArrowRight,
  Check,
  ClipboardCopy,
  Clock,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { InstagramPulseAnalysis } from '../utils/instagramPulseUtils';
import type { ComputedPulseAnalytics } from '../utils/pulseAnalytics';
import { buildChannelPulseActionBlueprint } from '../utils/creatorDnaPulseModel';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface ChannelPulseBlueprintCardProps {
  analytics: ComputedPulseAnalytics;
  handle: string;
  analysis?: InstagramPulseAnalysis | null;
  variant?: 'desktop' | 'mobile';
  onReplicateWinner?: () => void;
  onOpenCreatorDna?: () => void;
  onOpenBoard?: () => void;
}

export const ChannelPulseBlueprintCard: React.FC<ChannelPulseBlueprintCardProps> = ({
  analytics,
  handle,
  analysis = null,
  variant = 'desktop',
  onReplicateWinner,
  onOpenCreatorDna,
  onOpenBoard,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [copiedBrief, setCopiedBrief] = useState(false);

  const blueprint = useMemo(
    () => buildChannelPulseActionBlueprint(analytics, handle, analysis),
    [analytics, handle, analysis]
  );

  const handleCopyBlueprint = async () => {
    try {
      await navigator.clipboard.writeText(blueprint.copyableBriefText);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = blueprint.copyableBriefText;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } finally {
        document.body.removeChild(textarea);
      }
    }
    setCopiedBrief(true);
    window.setTimeout(() => setCopiedBrief(false), 2200);
  };

  const momentumColor =
    blueprint.momentumTrend === 'up'
      ? 'text-[#22c55e] bg-[#22c55e]/12 border-[#22c55e]/35'
      : blueprint.momentumTrend === 'down'
        ? 'text-[#ef4444] bg-[#ef4444]/12 border-[#ef4444]/35'
        : 'text-[#d0d6e0] bg-[#191a1f] border-white/[0.12]';

  const isMobile = variant === 'mobile';

  return (
    <section
      aria-label={t('workspace:pulseBlueprint.nextVideoPublishBlueprint')}
      data-testid={
        isMobile ? 'mobile-pulse-next-video-blueprint' : 'pulse-next-video-blueprint'
      }
      className="relative overflow-hidden rounded-2xl border border-white/[0.09] bg-[#111215] p-4 sm:p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.12em] text-[#d0d6e0] font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-[#7c3aed] shrink-0" />
              <span>{t('workspace:pulseBlueprint.nextVideoBlueprint')}</span>
            </span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-mono font-medium tabular-nums ${momentumColor}`}
            >
              {blueprint.momentumTag}
            </span>
          </div>
          <h2 className="text-[15px] sm:text-base font-semibold tracking-[-0.02em] text-[#f7f8f8] leading-snug">
            {blueprint.headline}
          </h2>
        </div>

        {/* Fast-Path Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {blueprint.isReady && analytics.winnerReel && onReplicateWinner && (
            <button
              type="button"
              data-testid={
                isMobile ? 'mobile-blueprint-replicate-btn' : 'blueprint-replicate-btn'
              }
              onClick={onReplicateWinner}
              className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-3.5 rounded-xl bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <span>{t('workspace:pulseBlueprint.replicateInStudio')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            data-testid={
              isMobile ? 'mobile-blueprint-copy-brief-btn' : 'blueprint-copy-brief-btn'
            }
            onClick={() => void handleCopyBlueprint()}
            className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-3 rounded-xl border border-white/[0.10] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedBrief ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#22c55e]" />
                <span className="text-[#22c55e]">{t('workspace:pulseBlueprint.briefCopied')}</span>
              </>
            ) : (
              <>
                <ClipboardCopy className="w-3.5 h-3.5 text-[#8a8f98]" />
                <span>{t('workspace:pulseBlueprint.copyGrowthBrief')}</span>
              </>
            )}
          </button>
          {!isMobile && onOpenCreatorDna && (
            <button
              type="button"
              data-testid="blueprint-open-dna-btn"
              onClick={onOpenCreatorDna}
              className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-3 rounded-xl border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.2] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#7c3aed]" />
              <span>{t('workspace:pulseBlueprint.creatorDna')}</span>
            </button>
          )}
          {onOpenBoard && blueprint.isReady && (
            <button
              type="button"
              onClick={onOpenBoard}
              className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-3 rounded-xl border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.2] text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer transition-colors"
            >{t('workspace:pulseBlueprint.board')}</button>
          )}
        </div>
      </div>

      {/* 3-Pillar Publish-Ready Directives */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        <div className="rounded-xl bg-[#08090a] border border-white/[0.09] p-3 space-y-1 min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">{t('workspace:pulseBlueprint.targetRuntime')}</div>
          <div className="text-xs font-semibold text-[#f7f8f8] tabular-nums">
            {blueprint.targetDurationLabel}
          </div>
        </div>

        <div className="rounded-xl bg-[#08090a] border border-white/[0.09] p-3 space-y-1 min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">{t('workspace:pulseBlueprint.winningAngleReference')}</div>
          <div className="text-xs font-semibold text-[#f7f8f8] line-clamp-2">
            {blueprint.winningAngle}
          </div>
        </div>

        <div className="rounded-xl bg-[#08090a] border border-white/[0.09] p-3 space-y-1 min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">{t('workspace:pulseBlueprint.hookAmpCaptionRule')}</div>
          <div className="text-xs text-[#d0d6e0] leading-relaxed line-clamp-2">
            {blueprint.hookDirective}
          </div>
        </div>
      </div>

      {/* Mobile Parity: Compact 2x2 Pulse Signals when snapshot data exists */}
      {isMobile && blueprint.isReady && (
        <div
          data-testid="mobile-pulse-signals-grid"
          className="grid grid-cols-2 gap-2.5 pt-1 border-t border-white/[0.08]"
        >
          <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#8a8f98]">
              <Clock className="w-3 h-3 text-[#d0d6e0] shrink-0" />
              <span className="truncate">{t('workspace:pulseBlueprint.sweetSpot')}</span>
            </div>
            <div className="text-xs font-semibold text-[#f7f8f8] truncate tabular-nums">
              {analytics.signals.durationSweetSpot.headline}
            </div>
            <div className="text-[10px] font-mono text-[#d0d6e0] truncate">
              {analytics.signals.durationSweetSpot.badge}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#8a8f98]">
              <AlignLeft className="w-3 h-3 text-[#22c55e] shrink-0" />
              <span className="truncate">{t('workspace:pulseBlueprint.hookClarity')}</span>
            </div>
            <div className="text-xs font-semibold text-[#f7f8f8] truncate">
              {analytics.signals.captionClarity.headline}
            </div>
            <div className="text-[10px] font-mono text-[#22c55e] truncate">
              {analytics.signals.captionClarity.badge}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#8a8f98]">
              <MessageSquare className="w-3 h-3 text-[#7c3aed] shrink-0" />
              <span className="truncate">{t('workspace:pulseBlueprint.discussion')}</span>
            </div>
            <div className="text-xs font-semibold text-[#f7f8f8] truncate">
              {analytics.signals.discussionDriver.headline}
            </div>
            <div className="text-[10px] font-mono text-[#d0d6e0] truncate">
              {analytics.signals.discussionDriver.badge}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#8a8f98]">
              <Activity className="w-3 h-3 text-[#22c55e] shrink-0" />
              <span className="truncate">{t('workspace:pulseBlueprint.momentum')}</span>
            </div>
            <div className="text-xs font-semibold text-[#f7f8f8] truncate tabular-nums">
              {analytics.signals.momentumCadence.headline}
            </div>
            <div className="text-[10px] font-mono text-[#8a8f98] truncate">
              {analytics.signals.momentumCadence.badge}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
