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
      ? 'text-emerald-300 bg-emerald-500/12 border-emerald-400/30'
      : blueprint.momentumTrend === 'down'
        ? 'text-rose-300 bg-rose-500/12 border-rose-400/30'
        : 'text-amber-300 bg-amber-500/12 border-amber-400/30';

  const isMobile = variant === 'mobile';

  return (
    <section
      aria-label="Next-Video Publish Blueprint"
      data-testid={
        isMobile ? 'mobile-pulse-next-video-blueprint' : 'pulse-next-video-blueprint'
      }
      className="rounded-2xl border border-[#F59E0B]/25 bg-gradient-to-br from-[#141820] via-[#111419] to-[#0D1015] p-4 sm:p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.12em] text-[#F59E0B] font-semibold">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Next-Video Blueprint</span>
            </span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-mono font-medium tabular-nums ${momentumColor}`}
            >
              {blueprint.momentumTag}
            </span>
          </div>
          <h2 className="text-[15px] sm:text-base font-semibold text-[#F8FAFC] leading-snug">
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
              className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-3.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <span>Replicate in Studio</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            data-testid={
              isMobile ? 'mobile-blueprint-copy-brief-btn' : 'blueprint-copy-brief-btn'
            }
            onClick={() => void handleCopyBlueprint()}
            className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-3 rounded-xl border border-white/[0.10] bg-[#0B0D10] hover:border-[#F59E0B]/45 text-xs font-medium text-[#E4E4E7] hover:text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedBrief ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300">Brief Copied</span>
              </>
            ) : (
              <>
                <ClipboardCopy className="w-3.5 h-3.5 text-[#F59E0B]" />
                <span>Copy Growth Brief</span>
              </>
            )}
          </button>
          {!isMobile && onOpenCreatorDna && (
            <button
              type="button"
              data-testid="blueprint-open-dna-btn"
              onClick={onOpenCreatorDna}
              className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-3 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:border-white/[0.2] text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
              <span>Creator DNA</span>
            </button>
          )}
          {onOpenBoard && blueprint.isReady && (
            <button
              type="button"
              onClick={onOpenBoard}
              className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-3 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:border-white/[0.2] text-xs font-medium text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer transition-colors"
            >
              Board →
            </button>
          )}
        </div>
      </div>

      {/* 3-Pillar Publish-Ready Directives */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        <div className="rounded-xl bg-[#0B0D10]/90 border border-white/[0.07] p-3 space-y-1 min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
            Target Runtime
          </div>
          <div className="text-xs font-semibold text-[#F8FAFC] tabular-nums">
            {blueprint.targetDurationLabel}
          </div>
        </div>

        <div className="rounded-xl bg-[#0B0D10]/90 border border-white/[0.07] p-3 space-y-1 min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
            Winning Angle Reference
          </div>
          <div className="text-xs font-semibold text-[#F8FAFC] line-clamp-2">
            {blueprint.winningAngle}
          </div>
        </div>

        <div className="rounded-xl bg-[#0B0D10]/90 border border-white/[0.07] p-3 space-y-1 min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
            Hook &amp; Caption Rule
          </div>
          <div className="text-xs text-[#D4D4D8] leading-relaxed line-clamp-2">
            {blueprint.hookDirective}
          </div>
        </div>
      </div>

      {/* Mobile Parity: Compact 2x2 Pulse Signals when snapshot data exists */}
      {isMobile && blueprint.isReady && (
        <div
          data-testid="mobile-pulse-signals-grid"
          className="grid grid-cols-2 gap-2.5 pt-1 border-t border-white/[0.06]"
        >
          <div className="rounded-xl border border-white/[0.07] bg-[#0B0D10]/85 p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
              <Clock className="w-3 h-3 text-[#F59E0B] shrink-0" />
              <span className="truncate">Sweet Spot</span>
            </div>
            <div className="text-xs font-semibold text-[#F8FAFC] truncate tabular-nums">
              {analytics.signals.durationSweetSpot.headline}
            </div>
            <div className="text-[10px] font-mono text-[#F59E0B] truncate">
              {analytics.signals.durationSweetSpot.badge}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#0B0D10]/85 p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
              <AlignLeft className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="truncate">Hook Clarity</span>
            </div>
            <div className="text-xs font-semibold text-[#F8FAFC] truncate">
              {analytics.signals.captionClarity.headline}
            </div>
            <div className="text-[10px] font-mono text-emerald-400 truncate">
              {analytics.signals.captionClarity.badge}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#0B0D10]/85 p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
              <MessageSquare className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="truncate">Discussion</span>
            </div>
            <div className="text-xs font-semibold text-[#F8FAFC] truncate">
              {analytics.signals.discussionDriver.headline}
            </div>
            <div className="text-[10px] font-mono text-sky-400 truncate">
              {analytics.signals.discussionDriver.badge}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#0B0D10]/85 p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
              <Activity className="w-3 h-3 text-[#F59E0B] shrink-0" />
              <span className="truncate">Momentum</span>
            </div>
            <div className="text-xs font-semibold text-[#F8FAFC] truncate tabular-nums">
              {analytics.signals.momentumCadence.headline}
            </div>
            <div className="text-[10px] font-mono text-[#A1A1AA] truncate">
              {analytics.signals.momentumCadence.badge}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
