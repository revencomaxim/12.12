import React, { useMemo, useState } from 'react';
import { Instagram, SlidersHorizontal, Sparkles, TrendingUp } from 'lucide-react';
import { ChannelPulseBlueprintCard } from './ChannelPulseBlueprintCard';
import { DailyInstagramPulsePanel } from './DailyInstagramPulsePanel';
import { DesktopChannelPulseHub } from './DesktopChannelPulseHub';
import { OutlierWinnerBanner } from './OutlierWinnerBanner';
import { ReelNativePlayerModal } from './ReelNativePlayerModal';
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
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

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
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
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
      {/* DESKTOP (>= 768px): Redesigned Obsidian + Tungsten Amber Creator Analytics Hub */}
      <div className="hidden md:block">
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
        />
      </div>

      {/* MOBILE (< 768px): Strictly Preserved Original Pulse Layout */}
      <div className="md:hidden max-w-[1360px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#222B35]">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#38bdf8]" />
              <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">{t('explore:channelPerformance.channelAnalyticsPersonalFeed')}{' '}</span>
            </div>
            <h1 className="font-title text-[22px] font-semibold text-[#F3F5F7]">{t('explore:channelPerformance.myChannelPerformance')}{' '}</h1>
            <p className="text-[13px] text-[#8D99A6]">
              {cleanHandle
                ? `Live Instagram Pulse & personal outlier detection scoped strictly to @${cleanHandle}.`
                : 'Connect your Instagram handle to monitor personal Reel views, engagement, and outliers.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={onOpenProfileSettings}
              className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-lg bg-[#13181E] border border-[#222B35] hover:border-[#38bdf8] text-[12px] font-medium text-[#D6DEE6] cursor-pointer"
            >
              <Instagram className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>{cleanHandle ? `@${cleanHandle}` : 'Configure IG Handle'}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-pulse-header-dna-btn"
              onClick={onOpenProfileSettings}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-lg bg-[#13181E] border border-[#222B35] hover:border-cyan-400/50 text-[12px] font-medium text-[#CBD5E1] cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
              <span>{t('explore:channelPerformance.creatorDna')}</span>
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
              <span className="text-[13px] text-[#d0d6e0]">{t('explore:channelPerformance.syncYourInstagramChannelBelowTo')}{' '}</span>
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

        {/* Daily Instagram Pulse Full Panel */}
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
        />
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
