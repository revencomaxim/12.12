import React, { Suspense, useMemo, useState } from 'react';
import { Instagram, Loader2, SlidersHorizontal, Sparkles, TrendingUp } from 'lucide-react';
import { lazyWithRetry } from '../utils/chunkLoadRecovery';
import { ChannelPulseBlueprintCard } from './ChannelPulseBlueprintCard';
import { OutlierWinnerBanner } from './OutlierWinnerBanner';
import { ReelNativePlayerModal } from './ReelNativePlayerModal';

const DesktopChannelPulseHub = lazyWithRetry(() =>
  import('./DesktopChannelPulseHub').then((m) => ({ default: m.DesktopChannelPulseHub }))
);
const DailyInstagramPulsePanel = lazyWithRetry(() =>
  import('./DailyInstagramPulsePanel').then((m) => ({ default: m.DailyInstagramPulsePanel }))
);
import {
  ReelContextAttachModal,
  type ReelContextAttachResult,
} from './ReelContextAttachModal';
import {
  detectPulseOutlierInsight,
  type CopilotNextMoveChip,
  type PulseOutlierInsight,
} from '../utils/copilotAgentUtils';
import {
  filterPulsePostsByTimeline,
  normalizePulseTimelineWindow,
  type InstagramBoardSuggestion,
  type InstagramDailyPulseState,
  type InstagramPulseReminder,
  type PulseTimelineWindow,
} from '../utils/instagramPulseUtils';
import {
  buildPulseReelGlobalItem,
  computePulseSignals,
  dedupePulseReels,
} from '../utils/pulseAnalytics';
import type { ScriptBlueprint, VideoAnalysisResult } from '../types/script';
import type {
  DissectReelPayload,
  GlobalReelItem,
  ReelWorkspaceTransferPayload,
} from '../types/reelsFeed';
import type { MakeAnotherSeedResult } from '../utils/insightsAndStyleUx4';

interface ChannelPerformanceViewProps {
  igPulseState: InstagramDailyPulseState;
  isSyncingIgPulse: boolean;
  igPulseError: string | null;
  connectedIgHandle?: string | null;
  isAiDrawerOpen?: boolean;
  vaultScripts: ScriptBlueprint[];
  savedAnalyses: VideoAnalysisResult[];
  ultraEcoMode?: boolean;
  onChangeIgPulseUrl: (nextUrl: string) => void;
  onToggleIgPulseAutoSync: (enabled: boolean) => void;
  onChangeIgPulseTimelineWindow?: (timelineWindow: PulseTimelineWindow) => void;
  onSyncIgPulseNow: (overrideUrl?: string, options?: { forceRefresh?: boolean }) => Promise<void>;
  onScheduleIgPulseReminder: (reminder: InstagramPulseReminder) => void;
  onScheduleAllIgPulseReminders: (reminders: InstagramPulseReminder[]) => void;
  onDropIgPulseSuggestion: (suggestion: InstagramBoardSuggestion) => void;
  onDropAllIgPulseSuggestions: (suggestions: InstagramBoardSuggestion[]) => void;
  onUpdateIgPostVerifiedViews?: (shortcode: string, exactViews: number | null) => void;
  onApplyBulkVerifiedViews?: (viewsMap: Record<string, number>) => void;
  onOpenStrategyBoard: () => void;
  onOpenProfileSettings: () => void;
  onTriggerPulseOutlierAction?: (chip: CopilotNextMoveChip) => void;
  onAttachReelContextAndDissect?: (
    insight: PulseOutlierInsight,
    result: ReelContextAttachResult
  ) => Promise<void>;
  onDissectReelIntoScript?: (payload: DissectReelPayload) => void;
  onSendReelToVideoAnalyzer?: (payload: ReelWorkspaceTransferPayload) => void;
  onSendReelToBoardAgent?: (payload: ReelWorkspaceTransferPayload) => void;
  onAdaptInStudio?: (reel: GlobalReelItem) => void;
  onMakeAnotherFromInsight?: (seed: MakeAnotherSeedResult) => void;
  onExploreViralReels?: () => void;
}

export const ChannelPerformanceView: React.FC<ChannelPerformanceViewProps> = ({
  igPulseState,
  isSyncingIgPulse,
  igPulseError,
  connectedIgHandle,
  isAiDrawerOpen = false,
  vaultScripts,
  savedAnalyses,
  ultraEcoMode = false,
  onChangeIgPulseUrl,
  onToggleIgPulseAutoSync,
  onChangeIgPulseTimelineWindow,
  onSyncIgPulseNow,
  onScheduleIgPulseReminder,
  onScheduleAllIgPulseReminders,
  onDropIgPulseSuggestion,
  onDropAllIgPulseSuggestions,
  onUpdateIgPostVerifiedViews,
  onApplyBulkVerifiedViews,
  onOpenStrategyBoard,
  onOpenProfileSettings,
  onTriggerPulseOutlierAction,
  onAttachReelContextAndDissect,
  onDissectReelIntoScript,
  onSendReelToVideoAnalyzer,
  onSendReelToBoardAgent,
  onAdaptInStudio,
  onMakeAnotherFromInsight,
  onExploreViralReels,
}) => {
  const [attachingInsight, setAttachingInsight] = useState<PulseOutlierInsight | null>(null);
  const [playingReel, setPlayingReel] = useState<GlobalReelItem | null>(null);

  const personalOutlierInsight = useMemo(
    () =>
      detectPulseOutlierInsight(
        igPulseState.latestSnapshot,
        vaultScripts,
        savedAnalyses
      ),
    [igPulseState.latestSnapshot, vaultScripts, savedAnalyses]
  );

  const handleDissectInsight = (insight: PulseOutlierInsight) => {
    if (!insight.context.hasRichContext && onAttachReelContextAndDissect) {
      setAttachingInsight(insight);
      return;
    }
    onTriggerPulseOutlierAction?.(insight.chip);
  };

  const handleReplicateReel = (reel: GlobalReelItem) => {
    if (onAdaptInStudio) {
      onAdaptInStudio(reel);
      return;
    }
    if (personalOutlierInsight) {
      handleDissectInsight(personalOutlierInsight);
      return;
    }
    onOpenStrategyBoard();
  };

  const cleanHandle = (
    connectedIgHandle ||
    igPulseState.instagramUrlOrHandle ||
    ''
  )
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/\/.*$/, '')
    .replace(/^@/, '')
    .trim();

  const mobileAnalytics = useMemo(() => {
    const rawPosts = igPulseState.latestSnapshot?.recentPosts || [];
    const deduped = dedupePulseReels(rawPosts);
    const windowId = normalizePulseTimelineWindow(igPulseState.timelineWindow);
    const filtered = filterPulsePostsByTimeline(deduped, windowId);
    return computePulseSignals(filtered);
  }, [igPulseState.latestSnapshot, igPulseState.timelineWindow]);

  return (
    <main data-testid="channel-performance-view">
      {/* DESKTOP (>= 768px): Lazy-Split Obsidian Creator Analytics Hub */}
      <div className="hidden md:block">
        <Suspense
          fallback={
            <div className="min-h-[320px] flex items-center justify-center gap-2 text-xs font-mono text-[#8a8f98] bg-[#08090a]">
              <Loader2 className="w-4 h-4 animate-spin text-[#d0d6e0]" />
              <span>Loading Insights...</span>
            </div>
          }
        >
        <DesktopChannelPulseHub
          pulseState={igPulseState}
          isSyncing={isSyncingIgPulse}
          error={igPulseError}
          connectedIgHandle={connectedIgHandle}
          isAiDrawerOpen={isAiDrawerOpen}
          vaultScripts={vaultScripts}
          onChangeInstagramUrl={onChangeIgPulseUrl}
          onToggleAutoSyncDaily={onToggleIgPulseAutoSync}
          onChangeTimelineWindow={onChangeIgPulseTimelineWindow}
          onSyncNow={onSyncIgPulseNow}
          onScheduleReminder={onScheduleIgPulseReminder}
          onScheduleAllReminders={onScheduleAllIgPulseReminders}
          onDropSuggestionToBoard={onDropIgPulseSuggestion}
          onDropAllSuggestionsToBoard={onDropAllIgPulseSuggestions}
          onOpenBoardTab={onOpenStrategyBoard}
          onOpenProfileSettings={onOpenProfileSettings}
          onUpdatePostVerifiedViews={onUpdateIgPostVerifiedViews}
          onApplyBulkVerifiedViews={onApplyBulkVerifiedViews}
          onPlayReel={(reel) => setPlayingReel(reel)}
          onReplicateReel={handleReplicateReel}
          onMakeAnotherFromInsight={onMakeAnotherFromInsight}
          onExploreViralReels={onExploreViralReels}
        />
        </Suspense>
      </div>

      {/* MOBILE (< 768px): Closed-Loop Insights + Progressive Disclosure */}
      <div className="md:hidden max-w-[1360px] mx-auto px-4 sm:px-6 py-5 space-y-5">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-white/[0.08]">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#22c55e]" />
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a8f98]">
                INSIGHTS · YOUR REELS
              </span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-[#f7f8f8]">
              Insights
            </h1>
            <p className="text-xs text-[#8a8f98]">
              {cleanHandle
                ? `Real Instagram plays & winning patterns for @${cleanHandle}.`
                : 'Connect your Instagram handle to see what outperforms your baseline.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={onOpenProfileSettings}
              className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl bg-[#111215] border border-white/[0.09] hover:border-white/[0.18] text-xs font-medium text-[#d0d6e0] cursor-pointer"
            >
              <Instagram className="w-3.5 h-3.5 text-[#d0d6e0]" />
              <span>{cleanHandle ? `@${cleanHandle}` : 'Configure IG Handle'}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-pulse-header-dna-btn"
              onClick={onOpenProfileSettings}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl bg-[#191a1f] border border-white/[0.1] hover:border-white/[0.2] text-xs font-medium text-[#f7f8f8] cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#c4b5fd]" />
              <span>Your Style</span>
            </button>
          </div>
        </header>

        {/* Mobile Next-Video Publish Blueprint & Pulse Signals Parity */}
        <ChannelPulseBlueprintCard
          analytics={mobileAnalytics}
          handle={cleanHandle || igPulseState.latestSnapshot?.username || ''}
          analysis={igPulseState.latestAnalysis || null}
          variant="mobile"
          onReplicateWinner={
            mobileAnalytics.winnerReel
              ? () =>
                  handleReplicateReel(
                    buildPulseReelGlobalItem(
                      mobileAnalytics.winnerReel!,
                      cleanHandle || igPulseState.latestSnapshot?.username || '',
                      mobileAnalytics.winnerOutlierRatio
                    )
                  )
              : undefined
          }
          onOpenCreatorDna={onOpenProfileSettings}
          onOpenBoard={onOpenStrategyBoard}
        />

        {/* Personal Outlier Winner Banner (strictly own channel) */}
        {personalOutlierInsight ? (
          <OutlierWinnerBanner
            insight={personalOutlierInsight}
            testId="channel-personal-outlier-banner"
            onDissect={handleDissectInsight}
          />
        ) : (
          <div className="bg-[#111215] border border-white/[0.09] rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-[#c4b5fd] shrink-0" />
              <span className="text-[13px] text-[#d0d6e0]">
                Sync your Instagram channel below to highlight your highest-performing personal outlier Reel.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!cleanHandle) {
                  const input = document.getElementById('ig-pulse-handle-input') as HTMLInputElement | null;
                  input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  input?.focus();
                  return;
                }
                void onSyncIgPulseNow(cleanHandle, { forceRefresh: true });
              }}
              disabled={isSyncingIgPulse}
              className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-[12px] font-semibold cursor-pointer disabled:opacity-50 shrink-0 transition-colors"
            >
              {isSyncingIgPulse
                ? 'Syncing...'
                : cleanHandle
                  ? 'Sync My Channel'
                  : 'Enter @handle'}
            </button>
          </div>
        )}

        {/* Daily Instagram Pulse Full Panel (Lazy-Split for Mobile) */}
        <Suspense
          fallback={
            <div className="min-h-[240px] flex items-center justify-center gap-2 text-xs font-mono text-[#8a8f98] bg-[#08090a]">
              <Loader2 className="w-4 h-4 animate-spin text-[#d0d6e0]" />
              <span>Loading Insights...</span>
            </div>
          }
        >
        <DailyInstagramPulsePanel
          pulseState={igPulseState}
          isSyncing={isSyncingIgPulse}
          error={igPulseError}
          onChangeInstagramUrl={onChangeIgPulseUrl}
          onToggleAutoSyncDaily={onToggleIgPulseAutoSync}
          onChangeTimelineWindow={onChangeIgPulseTimelineWindow}
          onSyncNow={onSyncIgPulseNow}
          onScheduleReminder={onScheduleIgPulseReminder}
          onScheduleAllReminders={onScheduleAllIgPulseReminders}
          onDropSuggestionToBoard={onDropIgPulseSuggestion}
          onDropAllSuggestionsToBoard={onDropAllIgPulseSuggestions}
          onOpenBoardTab={onOpenStrategyBoard}
          onUpdatePostVerifiedViews={onUpdateIgPostVerifiedViews}
          onApplyBulkVerifiedViews={onApplyBulkVerifiedViews}
          onTriggerOutlierNextMove={onTriggerPulseOutlierAction}
          vaultScripts={vaultScripts}
          savedAnalyses={savedAnalyses}
          onDissectOutlierInsight={handleDissectInsight}
          onMakeAnotherFromInsight={onMakeAnotherFromInsight}
          onExploreViralReels={onExploreViralReels}
        />
        </Suspense>
      </div>

      <ReelContextAttachModal
        open={Boolean(attachingInsight)}
        insight={attachingInsight}
        vaultScripts={vaultScripts}
        ultraEcoMode={ultraEcoMode}
        onClose={() => setAttachingInsight(null)}
        onAttachAndDissect={async (result) => {
          const target = attachingInsight;
          setAttachingInsight(null);
          if (target && onAttachReelContextAndDissect) {
            await onAttachReelContextAndDissect(target, result);
          }
        }}
      />

      <ReelNativePlayerModal
        reel={playingReel}
        onClose={() => setPlayingReel(null)}
        onDissectIntoScript={onDissectReelIntoScript}
        onSendToVideoAnalyzer={onSendReelToVideoAnalyzer}
        onSendToBoardAgent={onSendReelToBoardAgent}
      />
    </main>
  );
};
