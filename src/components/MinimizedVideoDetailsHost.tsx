import React, { Suspense, useEffect, useState } from 'react';
import { lazyWithRetry } from '../utils/chunkLoadRecovery';
import { createPortal } from 'react-dom';
import { ArrowUp, X } from 'lucide-react';
import {
  clearMinimizedVideoDetails,
  restoreMinimizedVideoDetails,
  updateMinimizedVideoDetailsReel,
  useMinimizedVideoDetails,
} from '../utils/minimizedVideoDetailsStore';
import { getSafeR2MediaUrl, getSafeStreamProxyUrl } from '../types/reelsFeed';
import { getProxiedImageUrl } from '../utils/mediaProxy';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

const ReelNativePlayerModal = lazyWithRetry(() =>
  import('./ReelNativePlayerModal').then((m) => ({ default: m.ReelNativePlayerModal }))
);

/**
 * Global host for the in-memory minimized Video Details sheet.
 *
 * - While minimized: renders a compact Dark-Room floating restore pill cleanly above
 *   the mobile bottom navigation bar (and bottom-right on desktop) via portal.
 * - While restored: mounts `ReelNativePlayerModal` with the exact saved Reel, active tab,
 *   scroll offset, and cached AI breakdown intact.
 */
export const MinimizedVideoDetailsHost: React.FC = () => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const snapshot = useMinimizedVideoDetails();
  const [thumbFailed, setThumbFailed] = useState(false);

  const shortcode = snapshot?.reel.shortcode || null;
  useEffect(() => {
    setThumbFailed(false);
  }, [shortcode]);

  if (!snapshot) return null;

  if (snapshot.status === 'restored') {
    const { callbacks } = snapshot;
    return (
      <Suspense fallback={null}>
        <ReelNativePlayerModal
          isRestoredHost
          reel={snapshot.reel}
          creator={snapshot.creator}
          isCreatorTracked={snapshot.isCreatorTracked}
          isTrainedInBrain={snapshot.isTrainedInBrain}
          isMoreLikeThis={snapshot.isMoreLikeThis}
          initialTab={snapshot.activeTab}
          initialScrollTop={snapshot.savedScrollTop}
          initialCachedAnalysis={snapshot.cachedAnalysis}
          userId={snapshot.userId}
          onToggleTrackCreator={callbacks.onToggleTrackCreator}
          onToggleMoreLikeThis={callbacks.onToggleMoreLikeThis}
          onReelUpdated={(updated) => {
            updateMinimizedVideoDetailsReel(updated);
            callbacks.onReelUpdated?.(updated);
          }}
          onDissectIntoScript={
            callbacks.onDissectIntoScript
              ? (payload) => {
                  clearMinimizedVideoDetails();
                  callbacks.onDissectIntoScript?.(payload);
                }
              : undefined
          }
          onSendToVideoAnalyzer={
            callbacks.onSendToVideoAnalyzer
              ? (payload) => {
                  clearMinimizedVideoDetails();
                  callbacks.onSendToVideoAnalyzer?.(payload);
                }
              : undefined
          }
          onSendToBoardAgent={
            callbacks.onSendToBoardAgent
              ? (payload) => {
                  clearMinimizedVideoDetails();
                  callbacks.onSendToBoardAgent?.(payload);
                }
              : undefined
          }
          onAddReelToBoard={callbacks.onAddReelToBoard}
          onNavigatePrev={
            callbacks.onNavigatePrev
              ? () => {
                  clearMinimizedVideoDetails();
                  callbacks.onNavigatePrev?.();
                }
              : undefined
          }
          onNavigateNext={
            callbacks.onNavigateNext
              ? () => {
                  clearMinimizedVideoDetails();
                  callbacks.onNavigateNext?.();
                }
              : undefined
          }
          onClose={clearMinimizedVideoDetails}
        />
      </Suspense>
    );
  }

  if (typeof document === 'undefined') return null;

  const safeThumbUrl =
    getSafeR2MediaUrl(snapshot.reel.thumb_r2_url) ||
    getSafeStreamProxyUrl(snapshot.reel.thumb_proxy_url) ||
    getProxiedImageUrl(snapshot.reel.thumb_r2_url) ||
    `/api/reels/${encodeURIComponent(snapshot.reel.shortcode)}/thumb`;
  const creatorLabel = snapshot.reel.creator_handle
    ? `@${snapshot.reel.creator_handle.replace(/^@/, '')}`
    : snapshot.reel.title || 'Video Details';

  return createPortal(
    <div
      data-modal-portal="true"
      data-testid="minimized-video-details-pill"
      className="fixed left-1/2 -translate-x-1/2 bottom-[calc(80px+env(safe-area-inset-bottom))] md:left-auto md:right-6 md:translate-x-0 md:bottom-6 z-[45]"
    >
      <div
        role="button"
        tabIndex={0}
        aria-label={t('explore:auto.restoreVideoDetailsFor', { v1: creatorLabel })}
        onClick={restoreMinimizedVideoDetails}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            restoreMinimizedVideoDetails();
          }
        }}
        className="bg-[#111419]/95 backdrop-blur-md border border-[#38bdf8]/35 shadow-[0_8px_30px_rgba(0,0,0,0.55)] rounded-full pl-2.5 pr-1.5 py-1.5 flex items-center gap-2 max-w-[min(280px,calc(100vw-32px))] active:scale-95 transition-transform cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#38bdf8]"
      >
        <ArrowUp className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
        {safeThumbUrl && !thumbFailed && (
          <img
            src={safeThumbUrl}
            alt=""
            aria-hidden="true"
            onError={() => setThumbFailed(true)}
            className="w-5 h-5 rounded-full object-cover border border-white/15 shrink-0"
          />
        )}
        <span className="text-xs font-medium text-zinc-100 truncate min-w-0">
          {creatorLabel}
        </span>
        <button
          type="button"
          data-testid="minimized-video-details-dismiss"
          aria-label={t('explore:minimizedVideoHost.dismissMinimizedVideoDetails')}
          onClick={(e) => {
            e.stopPropagation();
            clearMinimizedVideoDetails();
          }}
          className="min-w-[24px] min-h-[24px] w-6 h-6 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>,
    document.body
  );
};
