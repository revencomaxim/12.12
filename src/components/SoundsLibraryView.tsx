import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Dna,
  Download,
  ExternalLink,
  Film,
  Flame,
  Loader2,
  Music,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { CreatorProfile } from '../utils/onboardingUtils';
import { aiFetch } from '../utils/aiClientUtils';
import {
  extractCreatorDnaFromProfile,
  type DnaMusicQueryPlan,
} from '../utils/audioDnaUtils';
import {
  formatTrackUsageDisplay,
  getAudioTrackSource,
  normalizeAndDedupeSounds,
  sanitizeAudioDownloadFilename,
  type AudioLibrarySortMode,
  type GlobalAudioTrackRow,
} from '../utils/audioLibraryUtils';
import {
  appendDeduplicatedSoundTracks,
  shouldPrefetchNextSoundsBatch,
} from '../utils/soundPrefetchUtils';
import {
  createSoundsSessionSeed,
  loadRecentSeenSoundIds,
  rankAndRotateDefaultSounds,
  recordRecentSeenSoundIds,
} from '../utils/soundsRotationUtils';
import { formatCompactMetric, type GlobalReelItem } from '../types/reelsFeed';
import { getSharedAudioContext, releaseMediaElement } from '../utils/mediaCleanupUtils';
import { getProxiedImageUrl } from '../utils/mediaProxy';
import {
  detectPeakDropWindow,
  encodeAudioBufferToWavBlob,
  getCachedTrackPeakWindow,
  getTrackPeakStartSec,
  setCachedTrackPeakWindow,
  type TrackPeakCandidate,
} from '../utils/audioClipUtils';
import { splitIntoMasonryColumns, useIsDesktop } from '../hooks/useIsDesktop';
import { SoundScrubber } from './SoundScrubber';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatNumber } from '../i18n/formatters';

interface SoundsLibraryViewProps {
  mode: 'library' | 'saved';
  creatorProfile?: CreatorProfile | null;
  onOpenSoundLab?: () => void;
  onOpenSfxVault?: () => void;
  onOpenDiscoverSounds?: () => void;
  onSelectReel?: (reel: GlobalReelItem) => void;
  onAdaptSoundInStudio?: (track: GlobalAudioTrackRow) => void;
  preferredAudioFormat?: 'wav' | 'm4a';
}

const PAGE_SIZE = 20;
const LIVE_BATCH_COOLDOWN_MS = 1_500;
const MAX_CONSECUTIVE_EMPTY_BATCHES = 2;

const SORT_OPTIONS: Array<{ id: AudioLibrarySortMode; label: string }> = [
  { id: 'dna', label: 'For Your DNA' },
  { id: 'trending', label: 'Trending' },
  { id: 'most_used', label: 'Most Used' },
  { id: 'newest', label: 'Newest' },
  { id: 'saved', label: 'Saved' },
];

function formatDurationMs(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function isDirectCatalogPreviewUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'itunes.apple.com' ||
      host.endsWith('.itunes.apple.com') ||
      host === 'mzstatic.com' ||
      host.endsWith('.mzstatic.com')
    );
  } catch {
    return false;
  }
}

interface SoundTrackCardProps {
  track: GlobalAudioTrackRow;
  mode: 'library' | 'saved';
  isActiveTrack: boolean;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  isDownloading: boolean;
  isSaving: boolean;
  isReelsExpanded: boolean;
  isLoadingReels: boolean;
  trackReels: GlobalReelItem[];
  isScrubberOpen: boolean;
  currentTime: number;
  mediaDuration: number;
  isLoopingRange: boolean;
  isPeakFlashing: boolean;
  onTogglePlay: (track: GlobalAudioTrackRow) => void;
  onJumpToPeakDrop: (track: GlobalAudioTrackRow, startSec?: number) => void;
  onToggleScrubber: (audioId: string) => void;
  onSeek: (track: GlobalAudioTrackRow, targetSec: number) => void;
  onPlayRange: (track: GlobalAudioTrackRow, startSec: number, endSec: number) => void;
  onUpdateLoopBounds: (audioId: string, startSec: number, endSec: number) => void;
  onStopLoopRange: () => void;
  onDownloadAudio: (track: GlobalAudioTrackRow, format: 'wav' | 'm4a') => void;
  downloadingFormat?: 'wav' | 'm4a' | null;
  onToggleSave: (track: GlobalAudioTrackRow) => void;
  onToggleReels: (audioId: string) => void;
  onSelectReel?: (reel: GlobalReelItem) => void;
  onAdaptSoundInStudio?: (track: GlobalAudioTrackRow) => void;
  onHotspotUpdated: (
    audioId: string,
    hotspot: { startSec: number; endSec: number; count: number }
  ) => void;
  onPeakWindowResolved?: (
    audioId: string,
    window: { startSec: number; endSec: number },
    durationSec: number
  ) => void;
  preferredAudioFormat?: 'wav' | 'm4a';
}

const SoundTrackCard = memo<SoundTrackCardProps>(
  ({
    track,
    mode,
    isActiveTrack,
    isPlaying,
    isLoadingAudio,
    isDownloading,
    isSaving,
    isReelsExpanded,
    isLoadingReels,
    trackReels,
    isScrubberOpen,
    currentTime,
    mediaDuration,
    isLoopingRange,
    isPeakFlashing,
    onTogglePlay,
    onJumpToPeakDrop,
    onToggleScrubber,
    onSeek,
    onPlayRange,
    onUpdateLoopBounds,
    onStopLoopRange,
    onDownloadAudio,
    downloadingFormat = null,
    onToggleSave,
    onToggleReels,
    onSelectReel,
    onAdaptSoundInStudio,
    onHotspotUpdated,
    onPeakWindowResolved,
    preferredAudioFormat = 'wav',
  }) => {
  const { t } = useLanguage();
    const durationStr = formatDurationMs(track.duration_ms);
    const usageLabel = formatTrackUsageDisplay(track);
    const isCatalogTrack = getAudioTrackSource(track) === 'catalog';
    const hasGlobalUsage = Boolean(track.global_usage_count || track.global_usage_label);
    const showScrubber = isActiveTrack || isScrubberOpen;
    const proxiedCoverUrl = getProxiedImageUrl(track.cover_url);
    const [coverFailed, setCoverFailed] = useState(false);

    useEffect(() => {
      setCoverFailed(false);
    }, [proxiedCoverUrl]);

    const metaTokens: Array<{ key: string; text: string; className?: string }> = [];
    if (usageLabel) {
      metaTokens.push({
        key: 'usage',
        text: usageLabel,
        className: hasGlobalUsage ? 'text-[#D4D4D8] font-medium' : 'text-[#A1A1AA]',
      });
    }
    if (track.avg_reel_views && track.avg_reel_views > 0) {
      metaTokens.push({
        key: 'views',
        text: t('explore:soundsLibrary.avgViews', { count: formatCompactMetric(track.avg_reel_views) }),
      });
    }
    if (durationStr && !isCatalogTrack) {
      metaTokens.push({
        key: 'duration',
        text: durationStr,
      });
    }
    if (track.is_trending) {
      metaTokens.push({
        key: 'rising',
        text: t('explore:soundsLibrary.rising'),
        className: 'text-sky-400',
      });
    }

    return (
      <article
        data-testid={`sound-track-card-${track.audio_id}`}
        className={`rounded-xl border bg-[#111419] p-3.5 sm:p-4 space-y-3 min-w-0 transition-colors ${
          isActiveTrack
            ? 'border-sky-500/45'
            : 'border-white/[0.08] hover:border-white/[0.15]'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          {/* Play Button / Cover */}
          <button
            type="button"
            aria-label={isPlaying ? t('explore:auto.pause', { v1: track.title }) : t('explore:auto.play', { v1: track.title })}
            onClick={() => onTogglePlay(track)}
            className={`relative w-12 h-12 rounded-lg border shrink-0 flex items-center justify-center overflow-hidden cursor-pointer transition-colors ${
              isPlaying
                ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                : 'border-white/[0.1] bg-[#0B0D10] text-[#F8FAFC] hover:border-sky-500/50'
            }`}
          >
            {proxiedCoverUrl && !coverFailed ? (
              <img
                src={proxiedCoverUrl}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-45"
                onError={() => {
                  setCoverFailed(true);
                }}
              />
            ) : (
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-br from-sky-500/18 via-[#151A22] to-[#0B0D10]"
              />
            )}
            <span className="relative z-10 flex items-center justify-center w-8 h-8 rounded-full bg-[#0B0D10]/75">
              {isLoadingAudio ? (
                <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 text-sky-400" />
              ) : (
                <Play className="w-4 h-4 translate-x-0.5" />
              )}
            </span>
          </button>

          {/* Track Meta */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="text-sm font-semibold text-[#F8FAFC] truncate">
                {track.title || t('explore:auto.untitledAudio')}
              </div>
              {track.dna_fit_reason && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-sky-500/30 bg-sky-500/10 text-[10px] font-medium text-sky-300 shrink-0 max-w-[180px] truncate">
                  <Dna className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{track.dna_fit_reason}</span>
                </span>
              )}
            </div>
            <div className="text-xs text-[#A1A1AA] truncate mt-0.5">
              {track.artist || (track.is_original ? 'Original Audio' : 'Unknown Artist')}
            </div>

            {track.dna_fit_reason && (
              <div className="sm:hidden mt-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-sky-500/30 bg-sky-500/10 text-[10px] font-medium text-sky-300 max-w-full truncate">
                  <Dna className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{track.dna_fit_reason}</span>
                </span>
              </div>
            )}

            {metaTokens.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#71717A] mt-1.5">
                {metaTokens.map((token, idx) => (
                  <React.Fragment key={token.key}>
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    <span className={token.className}>{token.text}</span>
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Interactive Scrubber & Beat Range Selector (mounted only when playing or expanded) */}
        {showScrubber && (
          <SoundScrubber
            track={track}
            isActiveTrack={isActiveTrack}
            isPlaying={isPlaying}
            currentTime={currentTime}
            mediaDuration={mediaDuration}
            isLoopingRange={isLoopingRange}
            onSeek={onSeek}
            onJumpToPeakDrop={onJumpToPeakDrop}
            onPlayRange={onPlayRange}
            onUpdateLoopBounds={onUpdateLoopBounds}
            onStopLoopRange={onStopLoopRange}
            onHotspotUpdated={onHotspotUpdated}
            onPeakWindowResolved={onPeakWindowResolved}
          />
        )}

        {/* Primary 1-Click Connective Tissue Row */}
        <div className="pt-2.5 border-t border-white/[0.06] space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid={`sound-save-vault-btn-${track.audio_id}`}
              disabled={isSaving}
              onClick={() => onToggleSave(track)}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap truncate cursor-pointer transition-colors ${
                track.is_saved
                  ? 'border-sky-500/45 bg-sky-500/12 text-sky-300'
                  : 'border-white/[0.08] bg-[#0B0D10] text-[#D4D4D8] hover:border-sky-500/40 hover:text-[#F8FAFC]'
              }`}
            >
              {track.is_saved ? (
                <BookmarkCheck className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Bookmark className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{track.is_saved ? t('explore:ideaNotes.saved') : t('explore:vaultHookBank.saveToVault')}</span>
            </button>

            <button
              type="button"
              data-testid={`sound-adapt-studio-btn-${track.audio_id}`}
              onClick={() => onAdaptSoundInStudio?.(track)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-2.5 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold whitespace-nowrap truncate cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {mode === 'saved' ? t('explore:ideaNotes.buildInStudio') : t('explore:auto.adaptInStudio')}
              </span>
            </button>
          </div>

          {/* Secondary Sound Utilities (100% Parity Across Mobile & Desktop) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onToggleReels(track.audio_id)}
                className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 rounded-md border text-xs md:text-[11px] font-medium cursor-pointer transition-colors ${
                  isReelsExpanded
                    ? 'border-white/[0.2] bg-white/[0.06] text-[#F8FAFC]'
                    : 'border-white/[0.08] bg-[#0B0D10] text-[#A1A1AA] hover:text-[#F8FAFC]'
                }`}
              >
                <Film className="w-3.5 h-3.5 md:w-3 md:h-3" />
                <span>{t('explore:soundsLibrary.reels')}</span>
              </button>

              <button
                type="button"
                data-testid={`sound-trim-toggle-btn-${track.audio_id}`}
                onClick={() => onToggleScrubber(track.audio_id)}
                className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 rounded-md border text-xs md:text-[11px] font-medium cursor-pointer transition-colors ${
                  showScrubber
                    ? 'border-sky-500/45 bg-sky-500/12 text-sky-300'
                    : 'border-white/[0.08] bg-[#0B0D10] text-[#A1A1AA] hover:text-[#F8FAFC]'
                }`}
              >
                <Scissors className="w-3.5 h-3.5 md:w-3 md:h-3" />
                <span>{t('explore:soundsLibrary.trimClip')}</span>
              </button>

              <button
                type="button"
                data-testid={`sound-peak-drop-btn-${track.audio_id}`}
                onClick={() => onJumpToPeakDrop(track)}
                title={t('explore:soundsLibrary.jumpStraightToTheSongS')}
                className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 rounded-md border text-xs md:text-[11px] font-medium cursor-pointer transition-all duration-200 ${
                  isPeakFlashing
                    ? 'border-[#7c3aed]/70 bg-[#7c3aed]/20 text-[#c4b5fd]'
                    : 'border-white/[0.09] bg-[#191a1f] text-[#d0d6e0] hover:border-white/[0.16] hover:text-[#f7f8f8]'
                }`}
              >
                <Flame className="w-3.5 h-3.5 md:w-3 md:h-3 shrink-0 text-sky-400" />
                <span>{t('explore:soundsLibrary.peakDrop')}</span>
              </button>
            </div>

            {/* Unified Responsive Creator DNA Preferred Audio Format (.WAV NLE or .M4A) + Secondary */}
            <div
              data-testid={`sound-download-group-${track.audio_id}`}
              className="inline-flex flex-wrap items-center gap-1.5"
            >
              {preferredAudioFormat === 'wav' ? (
                <>
                  <button
                    type="button"
                    data-testid={`sound-download-wav-btn-${track.audio_id}`}
                    disabled={isDownloading}
                    onClick={() => onDownloadAudio(track, 'wav')}
                    title={t('explore:soundsLibrary.downloadUncompressed16BitPcmWav')}
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 rounded-md border border-sky-500/45 bg-sky-500/[0.12] text-sky-300 hover:border-sky-400/70 hover:bg-sky-500/[0.18] text-xs md:text-[11px] font-medium disabled:opacity-55 cursor-pointer transition-colors"
                  >
                    {isDownloading && downloadingFormat === 'wav' ? (
                      <Loader2 className="w-3.5 h-3.5 md:w-3 md:h-3 animate-spin text-sky-400" />
                    ) : (
                      <Download className="w-3.5 h-3.5 md:w-3 md:h-3" />
                    )}
                    <span>
                      {isDownloading && downloadingFormat === 'wav'
                        ? t('explore:auto.preparingWav')
                        : t('explore:auto.downloadWav')}
                    </span>
                    {!isDownloading && (
                      <span className="text-[9px] font-mono uppercase tracking-wider px-1 py-0.5 rounded bg-sky-500/20 text-sky-200">{t('explore:soundsLibrary.nle')}{' '}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid={`sound-download-m4a-btn-${track.audio_id}`}
                    disabled={isDownloading}
                    onClick={() => onDownloadAudio(track, 'm4a')}
                    title={t('explore:soundsLibrary.downloadCompactM4aAudio')}
                    className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-0 px-3 md:px-2 rounded-md border border-white/[0.08] bg-[#0B0D10] text-xs md:text-[11px] font-mono text-[#A1A1AA] hover:text-[#F8FAFC] hover:border-white/[0.2] disabled:opacity-55 cursor-pointer transition-colors"
                  >
                    {isDownloading && downloadingFormat === 'm4a' ? (
                      <Loader2 className="w-3.5 h-3.5 md:w-3 md:h-3 animate-spin text-sky-400" />
                    ) : (
                      <span>{t('explore:soundsLibrary.m4a')}</span>
                    )}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid={`sound-download-m4a-btn-${track.audio_id}`}
                    disabled={isDownloading}
                    onClick={() => onDownloadAudio(track, 'm4a')}
                    title={t('explore:soundsLibrary.downloadCompactM4aAudio')}
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 rounded-md border border-sky-500/45 bg-sky-500/[0.12] text-sky-300 hover:border-sky-400/70 hover:bg-sky-500/[0.18] text-xs md:text-[11px] font-medium disabled:opacity-55 cursor-pointer transition-colors"
                  >
                    {isDownloading && downloadingFormat === 'm4a' ? (
                      <Loader2 className="w-3.5 h-3.5 md:w-3 md:h-3 animate-spin text-sky-400" />
                    ) : (
                      <Download className="w-3.5 h-3.5 md:w-3 md:h-3" />
                    )}
                    <span>
                      {isDownloading && downloadingFormat === 'm4a'
                        ? 'Downloading...'
                        : t('explore:auto.downloadM4a')}
                    </span>
                    {!isDownloading && (
                      <span className="text-[9px] font-mono uppercase tracking-wider px-1 py-0.5 rounded bg-sky-500/20 text-sky-200">{t('explore:soundsLibrary.pref')}{' '}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid={`sound-download-wav-btn-${track.audio_id}`}
                    disabled={isDownloading}
                    onClick={() => onDownloadAudio(track, 'wav')}
                    title={t('explore:soundsLibrary.downloadUncompressedWavForNleTimelines')}
                    className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-0 px-3 md:px-2 rounded-md border border-white/[0.08] bg-[#0B0D10] text-xs md:text-[11px] font-mono text-[#A1A1AA] hover:text-[#F8FAFC] hover:border-white/[0.2] disabled:opacity-55 cursor-pointer transition-colors"
                  >
                    {isDownloading && downloadingFormat === 'wav' ? (
                      <Loader2 className="w-3.5 h-3.5 md:w-3 md:h-3 animate-spin text-sky-400" />
                    ) : (
                      <span>{t('explore:soundsLibrary.wav')}</span>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Expanded Reels Using This Sound */}
        {isReelsExpanded && (
          <div className="pt-2.5 border-t border-white/[0.06] space-y-2">
            {isLoadingReels ? (
              <div className="flex items-center gap-2 text-xs text-[#A1A1AA] py-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                <span>{t('explore:soundsLibrary.loadingReelsUsingThisAudio')}</span>
              </div>
            ) : trackReels.length === 0 ? (
              <div className="text-xs text-[#71717A] py-1">{t('explore:soundsLibrary.noLinkedReelsIndexedForThis')}{' '}</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {trackReels.slice(0, 8).map((reel) => (
                  <button
                    key={reel.shortcode}
                    type="button"
                    onClick={() => onSelectReel?.(reel)}
                    className="w-full flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#0B0D10] hover:border-sky-500/40 px-2.5 py-2 text-left cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F8FAFC] truncate">
                        {reel.title || reel.caption || `@${reel.creator_handle}`}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#71717A] truncate">
                        @{reel.creator_handle} · {formatCompactMetric(reel.views)}{' '}{t('explore:soundsLibrary.views')}{' '}</div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </article>
    );
  }
);

SoundTrackCard.displayName = 'SoundTrackCard';

export const SoundsLibraryView: React.FC<SoundsLibraryViewProps> = ({
  mode,
  creatorProfile,
  onOpenSoundLab,
  onOpenSfxVault,
  onOpenDiscoverSounds,
  onSelectReel,
  onAdaptSoundInStudio,
  preferredAudioFormat = 'wav',
}) => {
  useRequireNamespace('explore');
  const { t: tUi, language: uiLanguage } = useLanguage();
  const isDesktop = useIsDesktop();
  const [tracks, setTracks] = useState<GlobalAudioTrackRow[]>([]);
  const [totalCached, setTotalCached] = useState<number>(0);
  const [sort, setSort] = useState<AudioLibrarySortMode>(mode === 'saved' ? 'saved' : 'trending');
  const [includeOriginalAudio, setIncludeOriginalAudio] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [pulling, setPulling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prefetchError, setPrefetchError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Creator DNA mix metadata
  const [dnaQueries, setDnaQueries] = useState<DnaMusicQueryPlan[]>([]);
  const [dnaSummary, setDnaSummary] = useState<string>('');
  const dnaContext = useMemo(() => extractCreatorDnaFromProfile(creatorProfile), [creatorProfile]);

  // Track last live-pulled search query & predictive prefetch guards
  const lastLivePullQueryRef = useRef<string | null>(null);
  const loadedTrackIdsRef = useRef<Set<string>>(new Set());
  const isFetchingNextRef = useRef<boolean>(false);
  const lastLiveBatchAtRef = useRef<number>(0);
  const liveTrendingPageRef = useRef<number>(1);
  const consecutiveEmptyBatchesRef = useRef<number>(0);
  const pageTwoPreloadedKeyRef = useRef<string>('');
  const isMountedRef = useRef<boolean>(true);

  // ONE shared persistent HTMLAudioElement controller across all sound cards
  const sharedAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeTrackIdRef = useRef<string | null>(null);
  const loopRangeRef = useRef<{ startSec: number; endSec: number } | null>(null);
  const pendingSeekSecRef = useRef<number | null>(null);
  const pendingPeakCandidateRef = useRef<TrackPeakCandidate | null>(null);
  const peakFlashTimerRef = useRef<number | null>(null);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioLoadingId, setAudioLoadingId] = useState<string | null>(null);
  const [peakFlashId, setPeakFlashId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [mediaDuration, setMediaDuration] = useState<number>(0);
  const [isLoopingRange, setIsLoopingRange] = useState<boolean>(false);
  const [scrubberAudioId, setScrubberAudioId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingFormat, setDownloadingFormat] = useState<'wav' | 'm4a' | null>(null);
  const [downloadToast, setDownloadToast] = useState<string | null>(null);
  const peakDecodeInFlightRef = useRef<Map<string, Promise<{ startSec: number; endSec: number; durationSec: number } | null>>>(new Map());

  // Per-session rotation seed + soft-demotion seen history for fresh default Sounds browse
  const sessionSeedRef = useRef<string>(createSoundsSessionSeed());
  const initialSeenSoundIdsRef = useRef<string[]>(loadRecentSeenSoundIds());
  const [autoRefreshStatus, setAutoRefreshStatus] = useState<'fresh' | 'refreshing'>('fresh');

  // Expanded Reels for a track
  const [expandedAudioId, setExpandedAudioId] = useState<string | null>(null);
  const [loadingReelsId, setLoadingReelsId] = useState<string | null>(null);
  const [reelsByAudioId, setReelsByAudioId] = useState<Record<string, GlobalReelItem[]>>({});

  useEffect(() => {
    setSort(mode === 'saved' ? 'saved' : 'trending');
  }, [mode]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      lastLivePullQueryRef.current = null;
    }
    const t = window.setTimeout(() => setDebouncedQuery(trimmed), 260);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  // Keep loaded IDs synced for deduped infinite scroll
  useEffect(() => {
    loadedTrackIdsRef.current = new Set(tracks.map((t) => t.audio_id));
  }, [tracks]);

  // Lazily initialize ONE shared <audio> element with clean event listeners
  const getOrCreateSharedAudio = useCallback((): HTMLAudioElement => {
    if (sharedAudioRef.current) return sharedAudioRef.current;
    const el = new Audio();
    el.preload = 'metadata';

    const applyPendingSeek = () => {
      const pending = pendingSeekSecRef.current;
      const peakCandidate = pendingPeakCandidateRef.current;
      if ((pending === null && peakCandidate === null) || el.readyState < 1) return;
      const realDuration = Number.isFinite(el.duration) && el.duration > 0.5 ? el.duration : null;
      const rawTarget =
        peakCandidate !== null && realDuration !== null
          ? getTrackPeakStartSec(peakCandidate, realDuration)
          : (pending ?? 0);
      const maxDur =
        realDuration !== null ? Math.max(0, realDuration - 0.1) : rawTarget;
      const clamped = Math.max(0, Math.min(rawTarget, maxDur));
      try {
        el.currentTime = clamped;
        setCurrentTime(clamped);
        pendingSeekSecRef.current = null;
        pendingPeakCandidateRef.current = null;
      } catch {
        // Keep queued until canplay if media controller rejects early seek
      }
    };

    const syncDuration = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setMediaDuration(el.duration);
      }
      applyPendingSeek();
    };

    el.addEventListener('loadedmetadata', syncDuration);
    el.addEventListener('durationchange', syncDuration);

    el.addEventListener('canplay', () => {
      applyPendingSeek();
    });

    el.addEventListener('timeupdate', () => {
      if (pendingSeekSecRef.current !== null) {
        if (el.readyState >= 1) {
          applyPendingSeek();
        }
        return;
      }
      const range = loopRangeRef.current;
      if (range && el.currentTime >= range.endSec) {
        el.currentTime = range.startSec;
      }
      setCurrentTime(el.currentTime);
    });

    el.addEventListener('ended', () => {
      const range = loopRangeRef.current;
      if (range) {
        el.currentTime = range.startSec;
        void el.play().catch(() => {
          setPlayingId(null);
          loopRangeRef.current = null;
          setIsLoopingRange(false);
        });
        return;
      }
      setPlayingId(null);
    });

    sharedAudioRef.current = el;
    return el;
  }, []);

  const stopActiveAudio = useCallback(() => {
    pendingSeekSecRef.current = null;
    pendingPeakCandidateRef.current = null;
    loopRangeRef.current = null;
    setIsLoopingRange(false);
    setPlayingId(null);
    if (sharedAudioRef.current) {
      try {
        sharedAudioRef.current.pause();
      } catch {
        // Ignore cleanup edge cases
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (peakFlashTimerRef.current) {
        window.clearTimeout(peakFlashTimerRef.current);
        peakFlashTimerRef.current = null;
      }
      if (sharedAudioRef.current) {
        releaseMediaElement(sharedAudioRef.current);
        sharedAudioRef.current = null;
      }
    };
  }, []);

  const loadAndPlaySharedTrack = useCallback(
    async (
      track: GlobalAudioTrackRow,
      opts?: {
        startSec?: number;
        peakCandidate?: TrackPeakCandidate | null;
        loopRange?: { startSec: number; endSec: number } | null;
      }
    ) => {
      const id = track.audio_id;
      const audio = getOrCreateSharedAudio();
      const sameTrackLoaded = activeTrackIdRef.current === id && Boolean(audio.getAttribute('src'));
      const requestedStart =
        typeof opts?.startSec === 'number' && Number.isFinite(opts.startSec)
          ? Math.max(0, opts.startSec)
          : null;

      loopRangeRef.current = opts?.loopRange ?? null;
      setIsLoopingRange(Boolean(opts?.loopRange));

      if (sameTrackLoaded) {
        if (requestedStart !== null || opts?.peakCandidate) {
          if (audio.readyState >= 1) {
            const realDuration =
              Number.isFinite(audio.duration) && audio.duration > 0.5 ? audio.duration : null;
            const resolvedTarget =
              opts?.peakCandidate && realDuration !== null
                ? getTrackPeakStartSec(opts.peakCandidate, realDuration)
                : (requestedStart ?? 0);
            const maxDur =
              realDuration !== null ? Math.max(0, realDuration - 0.1) : resolvedTarget;
            const clamped = Math.max(0, Math.min(resolvedTarget, maxDur));
            try {
              audio.currentTime = clamped;
              pendingSeekSecRef.current = null;
              pendingPeakCandidateRef.current = null;
              setCurrentTime(clamped);
            } catch {
              pendingSeekSecRef.current = resolvedTarget;
              pendingPeakCandidateRef.current = opts?.peakCandidate ?? null;
              setCurrentTime(resolvedTarget);
            }
          } else {
            pendingSeekSecRef.current = requestedStart;
            pendingPeakCandidateRef.current = opts?.peakCandidate ?? null;
            if (requestedStart !== null) setCurrentTime(requestedStart);
          }
        } else {
          pendingSeekSecRef.current = null;
          pendingPeakCandidateRef.current = null;
        }
        try {
          await audio.play();
          setPlayingId(id);
        } catch {
          setError(`Could not play "${track.title}". Tap Play again or download the track.`);
          setPlayingId(null);
        }
        return;
      }

      audio.pause();
      activeTrackIdRef.current = id;
      pendingSeekSecRef.current = requestedStart !== null && requestedStart > 0 ? requestedStart : null;
      pendingPeakCandidateRef.current = opts?.peakCandidate ?? null;
      setActiveTrackId(id);
      setAudioLoadingId(id);
      setCurrentTime(requestedStart ?? 0);
      setMediaDuration(track.duration_ms ? track.duration_ms / 1000 : 0);
      setError(null);

      const tryPlayUrl = async (srcUrl: string): Promise<void> => {
        audio.src = srcUrl;
        audio.load();
        await audio.play();
      };

      try {
        const streamParams = new URLSearchParams();
        if (track.title) streamParams.set('title', track.title);
        if (track.artist) streamParams.set('artist', track.artist);
        const streamQuery = streamParams.toString();
        const proxyUrl = `/api/audio/${encodeURIComponent(id)}/stream${streamQuery ? `?${streamQuery}` : ''}`;
        try {
          await tryPlayUrl(proxyUrl);
        } catch (proxyErr) {
          if (isDirectCatalogPreviewUrl(track.audio_stream_url)) {
            await tryPlayUrl(track.audio_stream_url!);
          } else {
            throw proxyErr;
          }
        }
        setPlayingId(id);
      } catch {
        setError(`Could not play "${track.title}". Tap Play again or download the track.`);
        setPlayingId(null);
      } finally {
        setAudioLoadingId((curr) => (curr === id ? null : curr));
      }
    },
    [getOrCreateSharedAudio]
  );

  const handleTogglePlay = useCallback(
    (track: GlobalAudioTrackRow) => {
      if (playingId === track.audio_id) {
        stopActiveAudio();
        return;
      }
      void loadAndPlaySharedTrack(track, { loopRange: null });
      recordRecentSeenSoundIds([track.audio_id]);
    },
    [playingId, stopActiveAudio, loadAndPlaySharedTrack]
  );

  const decodeAndCacheTrackPeak = useCallback(
    async (
      track: GlobalAudioTrackRow
    ): Promise<{ startSec: number; endSec: number; durationSec: number } | null> => {
      const id = track.audio_id;
      const existing = getCachedTrackPeakWindow(id);
      if (existing && existing.durationSec) {
        return {
          startSec: existing.startSec,
          endSec: existing.endSec,
          durationSec: existing.durationSec,
        };
      }
      const inFlight = peakDecodeInFlightRef.current.get(id);
      if (inFlight) return inFlight;

      const ctx = getSharedAudioContext();
      if (!ctx) return null;

      const work = (async () => {
        try {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 9_000);
          const streamParams = new URLSearchParams({ full: '1' });
          if (track.title) streamParams.set('title', track.title);
          if (track.artist) streamParams.set('artist', track.artist);
          const res = await fetch(
            `/api/audio/${encodeURIComponent(id)}/stream?${streamParams.toString()}`,
            { method: 'GET', signal: controller.signal }
          ).finally(() => window.clearTimeout(timer));
          if (!res.ok) return null;
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('application/json') || ct.includes('text/html')) return null;
          const buf = await res.arrayBuffer();
          if (!buf || buf.byteLength < 64) return null;
          const decoded = await ctx.decodeAudioData(buf.slice(0));
          const detected = detectPeakDropWindow(
            decoded.getChannelData(0),
            decoded.sampleRate,
            decoded.duration,
            12
          );
          const cached = {
            startSec: detected.startSec,
            endSec: detected.endSec,
            durationSec: decoded.duration,
          };
          setCachedTrackPeakWindow(id, cached);
          return cached;
        } catch {
          return null;
        } finally {
          peakDecodeInFlightRef.current.delete(id);
        }
      })();

      peakDecodeInFlightRef.current.set(id, work);
      return work;
    },
    []
  );

  const handlePeakWindowResolved = useCallback(
    (audioId: string, window: { startSec: number; endSec: number }, durationSec: number) => {
      setCachedTrackPeakWindow(audioId, {
        startSec: window.startSec,
        endSec: window.endSec,
        durationSec,
      });
    },
    []
  );

  const handleJumpToPeakDrop = useCallback(
    async (track: GlobalAudioTrackRow, explicitStartSec?: number) => {
      const audio = getOrCreateSharedAudio();
      const sameTrackLoaded =
        activeTrackIdRef.current === track.audio_id && Boolean(audio.getAttribute('src'));
      const loadedDuration =
        sameTrackLoaded && Number.isFinite(audio.duration) && audio.duration > 0.5
          ? audio.duration
          : undefined;

      if (peakFlashTimerRef.current) {
        window.clearTimeout(peakFlashTimerRef.current);
      }
      setPeakFlashId(track.audio_id);
      peakFlashTimerRef.current = window.setTimeout(() => {
        setPeakFlashId((curr) => (curr === track.audio_id ? null : curr));
        peakFlashTimerRef.current = null;
      }, 950);

      // Ensure canonical peak window is resolved (decoded RMS peak when no IG highlight / community hotspot exists)
      const hasExplicitOrMetaPeak =
        (typeof explicitStartSec === 'number' &&
          Number.isFinite(explicitStartSec) &&
          explicitStartSec > 0) ||
        Boolean(track.most_downloaded_segment && track.most_downloaded_segment.count > 0) ||
        (typeof track.highlight_start_ms === 'number' &&
          Number.isFinite(track.highlight_start_ms) &&
          track.highlight_start_ms > 0) ||
        Boolean(getCachedTrackPeakWindow(track.audio_id));

      let resolvedDuration = loadedDuration;
      if (!hasExplicitOrMetaPeak) {
        setAudioLoadingId(track.audio_id);
        const decodedPeak = await decodeAndCacheTrackPeak(track);
        if (decodedPeak?.durationSec && !resolvedDuration) {
          resolvedDuration = decodedPeak.durationSec;
        }
      }

      const cachedPeak = getCachedTrackPeakWindow(track.audio_id);
      const peakCandidate: TrackPeakCandidate =
        typeof explicitStartSec === 'number' &&
        Number.isFinite(explicitStartSec) &&
        explicitStartSec > 0
          ? { ...track, peakStartSec: explicitStartSec }
          : cachedPeak
            ? { ...track, peakStartSec: cachedPeak.startSec }
            : track;

      const targetSec = getTrackPeakStartSec(peakCandidate, resolvedDuration);

      void loadAndPlaySharedTrack(track, {
        startSec: targetSec,
        peakCandidate,
        loopRange: null,
      });
    },
    [decodeAndCacheTrackPeak, getOrCreateSharedAudio, loadAndPlaySharedTrack]
  );

  const handleSeek = useCallback(
    (track: GlobalAudioTrackRow, targetSec: number) => {
      const audio = getOrCreateSharedAudio();
      const safeTarget = Number.isFinite(targetSec) ? Math.max(0, targetSec) : 0;

      // Release active clip loop when seeking outside [startSec, endSec] so playback does not snap back
      const activeLoop = loopRangeRef.current;
      if (
        activeLoop &&
        (safeTarget < activeLoop.startSec - 0.15 || safeTarget > activeLoop.endSec + 0.15)
      ) {
        loopRangeRef.current = null;
        setIsLoopingRange(false);
      }

      if (activeTrackIdRef.current === track.audio_id && audio.getAttribute('src')) {
        if (audio.readyState >= 1) {
          const maxDur =
            Number.isFinite(audio.duration) && audio.duration > 0
              ? Math.max(0, audio.duration - 0.1)
              : safeTarget;
          const clamped = Math.max(0, Math.min(safeTarget, maxDur));
          try {
            audio.currentTime = clamped;
            pendingSeekSecRef.current = null;
            setCurrentTime(clamped);
          } catch {
            pendingSeekSecRef.current = safeTarget;
            setCurrentTime(safeTarget);
          }
        } else {
          pendingSeekSecRef.current = safeTarget;
          setCurrentTime(safeTarget);
        }
        return;
      }
      void loadAndPlaySharedTrack(track, { startSec: safeTarget, loopRange: null });
    },
    [getOrCreateSharedAudio, loadAndPlaySharedTrack]
  );

  const handlePlayRange = useCallback(
    (track: GlobalAudioTrackRow, startSec: number, endSec: number) => {
      void loadAndPlaySharedTrack(track, {
        startSec,
        loopRange: { startSec, endSec },
      });
    },
    [loadAndPlaySharedTrack]
  );

  // Updates active loop bounds silently while user slides/resizes the amber clip box — NEVER seeks currentTime
  const handleUpdateLoopBounds = useCallback(
    (audioId: string, startSec: number, endSec: number) => {
      if (activeTrackIdRef.current === audioId && loopRangeRef.current) {
        loopRangeRef.current = { startSec, endSec };
      }
    },
    []
  );

  const handleStopLoopRange = useCallback(() => {
    stopActiveAudio();
  }, [stopActiveAudio]);

  const handleToggleScrubber = useCallback((audioId: string) => {
    setScrubberAudioId((prev) => (prev === audioId ? null : audioId));
  }, []);

  const handleHotspotUpdated = useCallback(
    (audioId: string, hotspot: { startSec: number; endSec: number; count: number }) => {
      setTracks((prev) =>
        prev.map((item) =>
          item.audio_id === audioId ? { ...item, most_downloaded_segment: hotspot } : item
        )
      );
    },
    []
  );

  const fetchDnaMix = useCallback(
    async (opts?: {
      page?: number;
      force?: boolean;
      append?: boolean;
      includeOrigOverride?: boolean;
      excludeIds?: string[];
    }) => {
      const nextPage = opts?.page ?? 1;
      const append = Boolean(opts?.append);
      const effectiveIncludeOrig =
        opts?.includeOrigOverride !== undefined ? opts.includeOrigOverride : includeOriginalAudio;

      if (append) {
        setIsLoadingMore(true);
        setPrefetchError(null);
      } else {
        setLoading(true);
        setPrefetchError(null);
        consecutiveEmptyBatchesRef.current = 0;
        liveTrendingPageRef.current = 1;
      }
      if (opts?.force && !append) setPulling(true);
      if (!append) setError(null);

      const timeoutController = new AbortController();
      const timeoutId = window.setTimeout(() => timeoutController.abort(), 20_000);
      try {
        const res = await aiFetch('/api/sounds/dna-mix', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: timeoutController.signal,
          body: JSON.stringify({
            dna: dnaContext,
            page: nextPage,
            limit: PAGE_SIZE,
            force: Boolean(opts?.force),
            includeOriginalAudio: effectiveIncludeOrig,
            ...(opts?.excludeIds && opts.excludeIds.length > 0
              ? { excludeIds: opts.excludeIds }
              : {}),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          tracks?: GlobalAudioTrackRow[];
          queries?: DnaMusicQueryPlan[];
          dnaSummary?: string;
          has_more?: boolean;
          total_available?: number;
          warning?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Could not generate Creator DNA sound mix.');
        }

        if (!isMountedRef.current) return { addedCount: 0, hasMore: false };

        const incoming = Array.isArray(data.tracks) ? data.tracks : [];
        if (Array.isArray(data.queries)) setDnaQueries(data.queries);
        if (typeof data.dnaSummary === 'string') setDnaSummary(data.dnaSummary);
        if (data.warning && !append) setStatusNotice(data.warning);

        let addedCount = incoming.length;
        setTracks((prev) => {
          if (!append) return incoming;
          const merged = appendDeduplicatedSoundTracks(prev, incoming);
          addedCount = merged.addedCount;
          return merged.nextTracks;
        });
        setPageNumber(nextPage);
        setHasMore(Boolean(data.has_more));
        setTotalCached((prev) =>
          typeof data.total_available === 'number'
            ? Math.max(data.total_available, incoming.length)
            : Math.max(prev, incoming.length)
        );
        return { addedCount, hasMore: Boolean(data.has_more) };
      } catch (err) {
        if (!isMountedRef.current) return { addedCount: 0, hasMore: false };
        const message =
          err instanceof Error ? err.message : 'Unable to load Creator DNA music mix.';
        if (append) {
          setPrefetchError(message);
        } else {
          setError(message);
          setHasMore(false);
        }
        return { addedCount: 0, hasMore: false };
      } finally {
        window.clearTimeout(timeoutId);
        setLoading(false);
        setIsLoadingMore(false);
        if (opts?.force && !append) setPulling(false);
      }
    },
    [dnaContext, includeOriginalAudio]
  );

  const fetchTracks = useCallback(
    async (opts?: {
      q?: string;
      sortOverride?: AudioLibrarySortMode;
      includeOrigOverride?: boolean;
      offset?: number;
      append?: boolean;
    }) => {
      const effectiveSort = mode === 'saved' ? 'saved' : opts?.sortOverride ?? sort;
      const effectiveQ = opts?.q !== undefined ? opts.q : debouncedQuery;
      const effectiveIncludeOrig =
        effectiveSort === 'saved'
          ? true
          : opts?.includeOrigOverride !== undefined
            ? opts.includeOrigOverride
            : includeOriginalAudio;
      const append = Boolean(opts?.append);
      const offset = opts?.offset ?? 0;

      // Preserve freshly pulled live search results when debounce settles on the same query
      if (
        !append &&
        opts?.q === undefined &&
        effectiveQ &&
        lastLivePullQueryRef.current &&
        effectiveQ.toLowerCase() === lastLivePullQueryRef.current
      ) {
        return;
      }

      // Route "For Your DNA" tab (without an explicit text search query) to DNA mix endpoint
      if (effectiveSort === 'dna' && !effectiveQ) {
        const res = await fetchDnaMix({
          page: Math.floor(offset / PAGE_SIZE) + 1,
          append,
          includeOrigOverride: effectiveIncludeOrig,
        });
        return res;
      }

      if (append) {
        setIsLoadingMore(true);
        setPrefetchError(null);
      } else {
        setLoading(true);
        setPrefetchError(null);
        consecutiveEmptyBatchesRef.current = 0;
        liveTrendingPageRef.current = 1;
      }
      if (!append) setError(null);
      try {
        const params = new URLSearchParams({
          sort: effectiveSort === 'dna' ? 'trending' : effectiveSort,
          limit: String(PAGE_SIZE),
          offset: String(offset),
          include_original: effectiveIncludeOrig ? '1' : '0',
        });
        if (effectiveQ) {
          params.set('q', effectiveQ);
        } else if (effectiveSort !== 'saved') {
          params.set('session_seed', sessionSeedRef.current);
          if (initialSeenSoundIdsRef.current.length > 0) {
            params.set('recent_seen', initialSeenSoundIdsRef.current.slice(0, 30).join(','));
          }
        }

        const res = await aiFetch(`/api/audio/library?${params.toString()}`, {
          method: 'GET',
        });
        const data = (await res.json().catch(() => ({}))) as {
          tracks?: GlobalAudioTrackRow[];
          total_cached?: number;
          has_more?: boolean;
          rotated?: boolean;
          auto_refresh?: { status?: 'fresh' | 'refreshing'; last_refreshed_at?: string | null };
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Could not load sounds library.');
        }
        if (!isMountedRef.current) return { addedCount: 0, hasMore: false };

        if (data.auto_refresh?.status === 'refreshing' || data.auto_refresh?.status === 'fresh') {
          setAutoRefreshStatus(data.auto_refresh.status);
        }

        const fetchedTracks = Array.isArray(data.tracks) ? data.tracks : [];
        // Client-side rotation fallback when server didn't already rotate default browse
        const rawTracks =
          !effectiveQ && effectiveSort !== 'saved' && data.rotated !== true && !append
            ? rankAndRotateDefaultSounds(fetchedTracks, {
                sessionSeed: sessionSeedRef.current,
                recentSeenIds: initialSeenSoundIdsRef.current,
                sort: effectiveSort,
                query: effectiveQ,
              })
            : fetchedTracks;
        if (!effectiveQ && effectiveSort !== 'saved' && !append && rawTracks.length > 0) {
          recordRecentSeenSoundIds(rawTracks.slice(0, 8).map((t) => t.audio_id));
        }
        let addedCount = rawTracks.length;
        setTracks((prev) => {
          if (!append) return rawTracks;
          const merged = appendDeduplicatedSoundTracks(prev, rawTracks);
          addedCount = merged.addedCount;
          return merged.nextTracks;
        });
        const nextTotal =
          typeof data.total_cached === 'number' ? data.total_cached : rawTracks.length;
        const nextHasMore =
          typeof data.has_more === 'boolean'
            ? data.has_more
            : offset + rawTracks.length < nextTotal;
        setTotalCached(nextTotal);
        setHasMore(nextHasMore);
        setPageNumber(Math.floor(offset / PAGE_SIZE) + 1);
        return { addedCount, hasMore: nextHasMore };
      } catch (err) {
        if (!isMountedRef.current) return { addedCount: 0, hasMore: false };
        const message = err instanceof Error ? err.message : 'Unable to load sounds library.';
        if (append) {
          setPrefetchError(message);
        } else {
          setError(message);
          setHasMore(false);
        }
        return { addedCount: 0, hasMore: false };
      } finally {
        if (isMountedRef.current) {
          setLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [mode, sort, debouncedQuery, includeOriginalAudio, fetchDnaMix]
  );

  useEffect(() => {
    void fetchTracks();
  }, [fetchTracks]);

  const visibleTracks = useMemo(
    () =>
      normalizeAndDedupeSounds(tracks, {
        includeOriginalAudio: mode === 'saved' || sort === 'saved' ? true : includeOriginalAudio,
        preserveSaved: mode === 'saved' || sort === 'saved',
      }),
    [tracks, includeOriginalAudio, mode, sort]
  );

  const desktopColumns = useMemo(
    () => splitIntoMasonryColumns(visibleTracks),
    [visibleTracks]
  );

  const handleToggleSave = useCallback(
    async (track: GlobalAudioTrackRow) => {
      const id = track.audio_id;
      setSavingId(id);
      setError(null);
      try {
        const res = await aiFetch(`/api/audio/${encodeURIComponent(id)}/save`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ saved: !Boolean(track.is_saved) }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          saved?: boolean;
          track?: GlobalAudioTrackRow | null;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Could not update saved sound.');
        }
        const nextSaved = Boolean(data.saved);
        setTracks((prev) => {
          if ((mode === 'saved' || sort === 'saved') && !nextSaved) {
            return prev.filter((item) => item.audio_id !== id);
          }
          const exists = prev.some((item) => item.audio_id === id);
          if (!exists && nextSaved && data.track) {
            return [{ ...data.track, is_saved: true }, ...prev];
          }
          return prev.map((item) =>
            item.audio_id === id
              ? { ...(data.track ?? item), is_saved: nextSaved }
              : item
          );
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save track.');
      } finally {
        setSavingId(null);
      }
    },
    [mode, sort]
  );

  const handleDownloadAudio = useCallback(
    async (track: GlobalAudioTrackRow, format: 'wav' | 'm4a' = 'm4a') => {
      const id = track.audio_id;
      const safeFormat: 'wav' | 'm4a' = format === 'wav' ? 'wav' : 'm4a';
      setDownloadingId(id);
      setDownloadingFormat(safeFormat);
      setDownloadToast(null);
      const { utf8Filename } = sanitizeAudioDownloadFilename(track.artist, track.title, safeFormat);

      const isValidAudioResponse = (resp: Response): boolean => {
        if (!resp.ok) return false;
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json') || ct.includes('text/html') || ct.includes('text/plain')) {
          return false;
        }
        return (
          ct === '' ||
          ct.startsWith('audio/') ||
          ct.includes('application/octet-stream') ||
          ct.startsWith('video/')
        );
      };

      try {
        let audioBlob: Blob | null = null;
        const dlParams = new URLSearchParams();
        if (track.title) dlParams.set('title', track.title);
        if (track.artist) dlParams.set('artist', track.artist);
        if (safeFormat === 'wav') dlParams.set('format', 'wav');
        const dlQuery = dlParams.toString();
        const res = await aiFetch(
          `/api/audio/${encodeURIComponent(id)}/download${dlQuery ? `?${dlQuery}` : ''}`,
          {
            method: 'GET',
          }
        );
        if (isValidAudioResponse(res)) {
          const candidateBlob = await res.blob();
          if (candidateBlob.size > 0 && !candidateBlob.type.toLowerCase().includes('json')) {
            audioBlob = candidateBlob;
          }
        }

        // Client-side WebAudio PCM WAV fallback if server WAV transcoding was unavailable
        if (!audioBlob && safeFormat === 'wav') {
          const streamParams = new URLSearchParams({ full: '1' });
          if (track.title) streamParams.set('title', track.title);
          if (track.artist) streamParams.set('artist', track.artist);
          let fallbackRes = await fetch(
            `/api/audio/${encodeURIComponent(id)}/stream?${streamParams.toString()}`
          ).catch(() => null);
          if ((!fallbackRes || !isValidAudioResponse(fallbackRes)) && isDirectCatalogPreviewUrl(track.audio_stream_url)) {
            fallbackRes = await fetch(track.audio_stream_url!).catch(() => null);
          }
          if (fallbackRes && isValidAudioResponse(fallbackRes)) {
            const ctx = getSharedAudioContext();
            if (ctx) {
              const rawBuf = await fallbackRes.arrayBuffer();
              if (rawBuf.byteLength > 64) {
                const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
                audioBlob = encodeAudioBufferToWavBlob(decoded);
              }
            }
          }
        }

        if (!audioBlob && safeFormat === 'm4a' && isDirectCatalogPreviewUrl(track.audio_stream_url)) {
          const previewRes = await fetch(track.audio_stream_url!);
          if (isValidAudioResponse(previewRes)) {
            const previewBlob = await previewRes.blob();
            if (previewBlob.size > 0 && !previewBlob.type.toLowerCase().includes('json')) {
              audioBlob = previewBlob;
            }
          }
        }

        if (!audioBlob) {
          setDownloadToast('Audio stream expired — try refreshing or Download Clip');
          return;
        }

        const objectUrl = URL.createObjectURL(audioBlob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = utf8Filename;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        window.setTimeout(() => {
          try {
            anchor.remove();
          } catch {
            // ignore if detached
          }
        }, 1_000);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5_000);
      } catch {
        setDownloadToast('Audio stream expired — try refreshing or Download Clip');
      } finally {
        setDownloadingId((curr) => (curr === id ? null : curr));
        setDownloadingFormat((curr) => (curr === safeFormat ? null : curr));
      }
    },
    []
  );

  const handlePullAudio = useCallback(
    async (
      pullMode: 'trending' | 'search',
      opts?: { append?: boolean; queryOverride?: string; page?: number; excludeIds?: string[] }
    ): Promise<{ addedCount: number }> => {
      const trimmed = (opts?.queryOverride ?? searchQuery).trim();
      if (pullMode === 'search' && !trimmed) return { addedCount: 0 };
      const append = Boolean(opts?.append);
      if (append) {
        setIsLoadingMore(true);
        setPrefetchError(null);
      } else {
        setPulling(true);
        setError(null);
        setStatusNotice(null);
        consecutiveEmptyBatchesRef.current = 0;
        liveTrendingPageRef.current = 1;
      }
      const timeoutController = new AbortController();
      const timeoutId = window.setTimeout(() => timeoutController.abort(), 20_000);
      try {
        const isUrl = /instagram\.com/i.test(trimmed);
        if (pullMode === 'search') {
          lastLivePullQueryRef.current = trimmed.toLowerCase();
          setDebouncedQuery(trimmed);
        } else if (!append) {
          lastLivePullQueryRef.current = null;
        }

        const body =
          pullMode === 'trending'
            ? {
                mode: 'trending',
                includeOriginalAudio,
                page: opts?.page ?? 1,
                ...(opts?.excludeIds && opts.excludeIds.length > 0
                  ? { excludeIds: opts.excludeIds }
                  : {}),
              }
            : isUrl
              ? { mode: 'link', url: trimmed }
              : { mode: 'search', query: trimmed, includeOriginalAudio };

        const res = await aiFetch('/api/audio/pull', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: timeoutController.signal,
          body: JSON.stringify(body),
        });
        const data = (await res.json().catch(() => ({}))) as {
          tracks?: GlobalAudioTrackRow[];
          warning?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Live audio pull failed.');
        }
        if (!isMountedRef.current) return { addedCount: 0 };

        const pulledTracks = Array.isArray(data.tracks) ? data.tracks : [];
        const dedupedPulled = normalizeAndDedupeSounds(pulledTracks, {
          includeOriginalAudio: isUrl ? true : includeOriginalAudio,
        });

        if (append) {
          let addedCount = 0;
          setTracks((prev) => {
            const merged = appendDeduplicatedSoundTracks(prev, dedupedPulled);
            addedCount = merged.addedCount;
            return merged.nextTracks;
          });
          setHasMore(false);
          return { addedCount };
        }

        if (dedupedPulled.length > 0) {
          setTracks(dedupedPulled);
          setTotalCached((prev) => Math.max(prev, dedupedPulled.length));
          setHasMore(false);
          setPulling(false);
          setStatusNotice(
            data.warning ||
              tUi('explore:soundsLibrary.foundUniqueTracks', { count: dedupedPulled.length })
          );
          return { addedCount: dedupedPulled.length };
        } else if (pullMode === 'search') {
          setTracks([]);
          setHasMore(false);
          setPulling(false);
          setStatusNotice(
            data.warning ||
              'No tracks matched — try artist + song title or paste an Instagram Reel/audio link.'
          );
          return { addedCount: 0 };
        } else {
          setPulling(false);
          setStatusNotice(data.warning || 'No new trending tracks found right now.');
          void fetchTracks();
          return { addedCount: 0 };
        }
      } catch (err) {
        if (!isMountedRef.current) return { addedCount: 0 };
        const message = err instanceof Error ? err.message : 'Unable to pull sounds right now.';
        if (append) {
          setPrefetchError(message);
        } else {
          setError(message);
        }
        return { addedCount: 0 };
      } finally {
        window.clearTimeout(timeoutId);
        setPulling(false);
        setIsLoadingMore(false);
      }
    },
    [searchQuery, includeOriginalAudio, fetchTracks]
  );

  // Automatic predictive next-batch loader (cached pages first -> paginated live pool with cooldown + empty-batch guard)
  const canPrefetchLivePool =
    mode === 'library' &&
    !debouncedQuery &&
    sort !== 'saved' &&
    consecutiveEmptyBatchesRef.current < MAX_CONSECUTIVE_EMPTY_BATCHES;

  const loadNextBatch = useCallback(
    async (opts?: { ignoreCooldown?: boolean }) => {
      if (loading || pulling || isFetchingNextRef.current) return;
      if (!hasMore && !canPrefetchLivePool) return;

      const needsLiveBatch = !hasMore || (sort === 'dna' && !debouncedQuery && pageNumber >= 2);
      if (
        needsLiveBatch &&
        !opts?.ignoreCooldown &&
        Date.now() - lastLiveBatchAtRef.current < LIVE_BATCH_COOLDOWN_MS
      ) {
        return;
      }

      isFetchingNextRef.current = true;
      try {
        if (hasMore) {
          if (sort === 'dna' && !debouncedQuery) {
            const res = await fetchDnaMix({
              page: pageNumber + 1,
              append: true,
              excludeIds: Array.from(loadedTrackIdsRef.current),
            });
            lastLiveBatchAtRef.current = Date.now();
            if (res.addedCount === 0) {
              consecutiveEmptyBatchesRef.current += 1;
            } else {
              consecutiveEmptyBatchesRef.current = 0;
            }
          } else {
            const res = await fetchTracks({
              offset: tracks.length,
              append: true,
            });
            if (res && res.addedCount === 0 && !res.hasMore) {
              consecutiveEmptyBatchesRef.current += 1;
            } else if (res && res.addedCount > 0) {
              consecutiveEmptyBatchesRef.current = 0;
            }
          }
          return;
        }

        if (canPrefetchLivePool) {
          lastLiveBatchAtRef.current = Date.now();
          if (sort === 'dna') {
            const res = await fetchDnaMix({
              page: pageNumber + 1,
              force: true,
              append: true,
              excludeIds: Array.from(loadedTrackIdsRef.current),
            });
            if (res.addedCount === 0) {
              consecutiveEmptyBatchesRef.current += 1;
            } else {
              consecutiveEmptyBatchesRef.current = 0;
            }
          } else {
            const nextLivePage = liveTrendingPageRef.current + 1;
            liveTrendingPageRef.current = nextLivePage;
            const res = await handlePullAudio('trending', {
              append: true,
              page: nextLivePage,
              excludeIds: Array.from(loadedTrackIdsRef.current),
            });
            if (res.addedCount === 0) {
              consecutiveEmptyBatchesRef.current += 1;
            } else {
              consecutiveEmptyBatchesRef.current = 0;
            }
          }
        }
      } finally {
        isFetchingNextRef.current = false;
      }
    },
    [
      loading,
      pulling,
      hasMore,
      canPrefetchLivePool,
      sort,
      debouncedQuery,
      pageNumber,
      tracks.length,
      fetchDnaMix,
      fetchTracks,
      handlePullAudio,
    ]
  );

  // Page 2+ pagination is driven on demand by the passive 30% scroll-depth listener below
  // (avoiding duplicate offset=0 + offset=20 requests on initial mount).

  // Passive RAF-throttled 30% scroll-depth predictive prefetch listener on [data-workspace-scroll-container="true"]
  useEffect(() => {
    if (mode !== 'library' || loading || visibleTracks.length === 0) return;
    if (!hasMore && !canPrefetchLivePool) return;

    const scrollEl =
      document.querySelector<HTMLElement>('[data-workspace-scroll-container="true"]') ?? null;

    let rafId: number | null = null;
    const evaluateScrollDepth = () => {
      rafId = null;
      if (!isMountedRef.current || isFetchingNextRef.current) return;

      const scrollTop = scrollEl ? scrollEl.scrollTop : window.scrollY;
      const scrollHeight = scrollEl
        ? scrollEl.scrollHeight
        : document.documentElement.scrollHeight;
      const clientHeight = scrollEl ? scrollEl.clientHeight : window.innerHeight;

      if (
        shouldPrefetchNextSoundsBatch({
          scrollTop,
          scrollHeight,
          clientHeight,
          totalLoadedTracks: visibleTracks.length,
          thresholdRatio: 0.3,
          minRemainingTracks: 10,
        })
      ) {
        void loadNextBatch();
      }
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluateScrollDepth);
    };

    const target: EventTarget = scrollEl ?? window;
    target.addEventListener('scroll', onScroll, { passive: true });
    // Post-load viewport fill check in case the loaded batch does not yet exceed 1.4x viewport height
    rafId = window.requestAnimationFrame(evaluateScrollDepth);

    return () => {
      target.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [mode, loading, visibleTracks.length, hasMore, canPrefetchLivePool, loadNextBatch]);

  const handleToggleReelsForAudio = useCallback(
    async (audioId: string) => {
      if (expandedAudioId === audioId) {
        setExpandedAudioId(null);
        return;
      }
      setExpandedAudioId(audioId);
      if (reelsByAudioId[audioId]) return;

      setLoadingReelsId(audioId);
      try {
        const res = await aiFetch(`/api/audio/${encodeURIComponent(audioId)}/reels`, {
          method: 'GET',
        });
        const data = (await res.json().catch(() => ({}))) as {
          reels?: GlobalReelItem[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Could not fetch Reels for this sound.');
        }
        setReelsByAudioId((prev) => ({
          ...prev,
          [audioId]: Array.isArray(data.reels) ? data.reels : [],
        }));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load Reels using this sound.');
      } finally {
        setLoadingReelsId(null);
      }
    },
    [expandedAudioId, reelsByAudioId]
  );

  const displayedCount = searchQuery.trim()
    ? visibleTracks.length
    : Math.max(visibleTracks.length, totalCached);

  return (
    <div
      data-testid={mode === 'saved' ? 'vault-saved-sounds-view' : 'discover-sounds-library-view'}
      className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5 min-w-0"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F8FAFC]">
              {mode === 'saved' ? tUi('explore:auto.savedSounds') : tUi('explore:sfxVault.soundsLibrary')}
            </h1>
            {mode === 'library' && (
              <span
                data-testid="sounds-auto-status-pill"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#22c55e]/30 bg-[#22c55e]/12 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-[#22c55e] whitespace-nowrap"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e]" aria-hidden="true" />
                <span>
                  {autoRefreshStatus === 'refreshing'
                    ? tUi('explore:soundsLibrary.autoUpdatingLive')
                    : tUi('explore:soundsLibrary.autoUpdatedLive')}
                </span>
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-[#A1A1AA] mt-1">
            {mode === 'saved'
              ? tUi('explore:soundsLibrary.bookmarkedTracksHint')
              : tUi('explore:soundsLibrary.risingAudioTracksCount', {
                  count: displayedCount,
                  formatted: formatNumber(displayedCount, uiLanguage),
                })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mode === 'library' && sort === 'dna' ? (
            <button
              type="button"
              data-testid="sounds-pull-dna-mix-btn"
              disabled={pulling || loading}
              onClick={() => void fetchDnaMix({ page: 1, force: true, append: false })}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {pulling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Dna className="w-3.5 h-3.5" />
              )}
              <span>{pulling ? 'Pulling...' : tUi('explore:soundsLibrary.pullDnaMix')}</span>
            </button>
          ) : mode === 'library' ? (
            <button
              type="button"
              data-testid="sounds-pull-trending-btn"
              disabled={pulling}
              onClick={() => void handlePullAudio('trending')}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {pulling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{pulling ? 'Pulling...' : tUi('explore:auto.pullTrending')}</span>
            </button>
          ) : null}


          {mode === 'saved' && onOpenDiscoverSounds && (
            <button
              type="button"
              onClick={onOpenDiscoverSounds}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Music className="w-3.5 h-3.5" />
              <span>{tUi('explore:soundsLibrary.browseSoundsLibrary')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Search + Sort Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 min-w-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === 'library' && searchQuery.trim()) {
              void handlePullAudio('search');
            } else {
              void fetchTracks({ q: searchQuery.trim() });
            }
          }}
          className="flex items-center gap-2 flex-1 min-w-0"
        >
          <div className="relative flex-1 min-w-0 overflow-hidden">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#71717A]" />
            <input
              type="text"
              size={1}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                mode === 'saved'
                  ? tUi('explore:auto.filterSavedTracksByTitle')
                  : tUi('explore:auto.searchSongsArtistsOrPaste')
              }
              className="w-full min-w-0 rounded-lg border border-white/[0.08] bg-[#111419] pl-9 pr-8 py-2.5 text-base sm:text-sm text-[#F8FAFC] placeholder:text-[#71717A] focus:border-sky-500/60 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label={tUi('explore:soundsLibrary.clearSoundSearch')}
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#71717A] hover:text-[#F8FAFC] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {mode === 'library' && (
            <button
              type="submit"
              disabled={pulling || !searchQuery.trim()}
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-white/[0.1] bg-[#111419] hover:border-sky-500/50 text-xs font-semibold text-[#F8FAFC] disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              {pulling ? tUi('explore:auto.pulling') : tUi('explore:auto.pullLive')}
            </button>
          )}
        </form>

        {mode === 'library' && (
          <div className="flex flex-wrap items-center gap-2 max-w-full shrink-0">
            <div
              role="group"
              aria-label={tUi('explore:soundsLibrary.sortAudioTracks')}
              className="flex items-center gap-1 overflow-x-auto scrollbar-none rounded-lg border border-white/[0.08] bg-[#111419] p-1 max-w-full shrink-0"
            >
              {SORT_OPTIONS.map((opt) => {
                const active = sort === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`sounds-sort-tab-${opt.id}`}
                    onClick={() => {
                      lastLivePullQueryRef.current = null;
                      setSort(opt.id);
                    }}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold'
                        : 'text-[#A1A1AA] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {opt.id === 'dna' && <Dna className="w-3 h-3 shrink-0" />}
                    <span>{tUi(`explore:soundSort.${opt.id}`)}</span>
                  </button>
                );
              })}
            </div>

            {sort !== 'saved' && (
              <div
                role="group"
                aria-label={tUi('explore:soundsLibrary.audioSourceFilter')}
                data-testid="sounds-original-audio-toggle"
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#111419] p-1 shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={!includeOriginalAudio}
                  onClick={() => {
                    lastLivePullQueryRef.current = null;
                    setIncludeOriginalAudio(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    !includeOriginalAudio
                      ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold'
                      : 'text-[#A1A1AA] hover:text-[#F8FAFC]'
                  }`}
                >{tUi('explore:soundsLibrary.musicOnly')}{' '}</button>
                <button
                  type="button"
                  aria-pressed={includeOriginalAudio}
                  onClick={() => {
                    lastLivePullQueryRef.current = null;
                    setIncludeOriginalAudio(true);
                  }}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    includeOriginalAudio
                      ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold'
                      : 'text-[#A1A1AA] hover:text-[#F8FAFC]'
                  }`}
                >{tUi('explore:soundsLibrary.originalAudio')}{' '}</button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Creator DNA Active Context Banner (shown on For Your DNA tab) */}
      {mode === 'library' && sort === 'dna' && !debouncedQuery && (
        <div
          data-testid="sounds-dna-context-banner"
          className="rounded-xl border border-sky-500/25 bg-[#111419] px-3.5 py-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Dna className="w-4 h-4 text-sky-400 shrink-0" />
              <div className="text-xs text-[#F8FAFC] font-medium truncate">{tUi('explore:soundsLibrary.curatedForYourCreatorDna')}{' '}
                <span className="text-sky-300">
                  {dnaSummary || dnaContext.niche || tUi('explore:auto.shortFormCreatorMix')}
                </span>
              </div>
            </div>
            <button
              type="button"
              disabled={pulling || loading}
              onClick={() => void fetchDnaMix({ page: 1, force: true, append: false })}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-sky-200 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${pulling ? 'animate-spin' : ''}`} />
              <span>{tUi('explore:soundsLibrary.refreshDnaMix')}</span>
            </button>
          </div>
          {dnaQueries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {dnaQueries.slice(0, 6).map((plan) => (
                <button
                  key={plan.query}
                  type="button"
                  onClick={() => {
                    setSearchQuery(plan.query);
                    void handlePullAudio('search', { queryOverride: plan.query });
                  }}
                  className="px-2 py-1 rounded-md border border-white/[0.08] bg-[#0B0D10] hover:border-sky-500/40 text-[11px] text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer transition-colors"
                >
                  {plan.query}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300"
        >
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-emerald-300/80 hover:text-emerald-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {downloadToast && (
        <div
          role="status"
          data-testid="sound-download-toast"
          className="flex items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-[#111419] px-3.5 py-2.5 text-xs text-sky-200 shadow-lg"
        >
          <span>{downloadToast}</span>
          <button
            type="button"
            onClick={() => setDownloadToast(null)}
            aria-label={tUi('explore:soundsLibrary.dismissDownloadNotice')}
            className="text-sky-300/80 hover:text-sky-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-300/80 hover:text-red-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Track List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl border border-white/[0.08] bg-[#111419] shimmer-skeleton"
            />
          ))}
        </div>
      ) : visibleTracks.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#111419] px-5 py-12 text-center space-y-3">
          <Volume2 className="w-7 h-7 text-sky-400 mx-auto" />
          <div className="text-sm font-semibold text-[#F8FAFC]">
            {mode === 'saved'
              ? tUi('explore:auto.savedSounds')
              : searchQuery.trim()
                ? tUi('explore:auto.noMatchingTracksFound')
                : sort === 'dna'
                  ? tUi('explore:auto.readyToBuildYourCreator')
                  : tUi('explore:auto.noSoundsInLibraryYet')}
          </div>
          <p className="text-xs text-[#A1A1AA] max-w-md mx-auto">
            {mode === 'saved'
              ? tUi('explore:auto.noSavedSoundsYetBookmark')
              : searchQuery.trim()
                ? tUi('explore:auto.noTracksMatchedTryArtist')
                : sort === 'dna'
                  ? tUi('explore:auto.generateTracksTailoredToYour')
                  : tUi('explore:auto.pullTrendingInstagramAudioOr')}
          </p>
          {mode === 'library' ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {searchQuery.trim() && (
                <button
                  type="button"
                  disabled={pulling}
                  onClick={() => void handlePullAudio('search')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#38bdf8] text-[#0B0D10] text-xs font-semibold cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{pulling ? 'Searching...' : tUi('explore:auto.searchSongsReels')}</span>
                </button>
              )}
              {sort === 'dna' ? (
                <button
                  type="button"
                  disabled={pulling}
                  onClick={() => void fetchDnaMix({ page: 1, force: true, append: false })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#38bdf8] text-[#0B0D10] text-xs font-semibold cursor-pointer"
                >
                  <Dna className="w-3.5 h-3.5" />
                  <span>{tUi('explore:soundsLibrary.pullDnaMix')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pulling}
                  onClick={() => void handlePullAudio('trending')}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    searchQuery.trim()
                      ? 'border border-white/[0.1] bg-[#0B0D10] text-[#F8FAFC] hover:border-sky-500/40'
                      : 'bg-[#38bdf8] text-[#0B0D10]'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${pulling ? 'animate-spin' : ''}`} />
                  <span>{tUi('explore:soundsLibrary.pullTrendingSounds')}</span>
                </button>
              )}
            </div>
          ) : (
            onOpenDiscoverSounds && (
              <button
                type="button"
                onClick={onOpenDiscoverSounds}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#38bdf8] text-[#0B0D10] text-xs font-semibold cursor-pointer"
              >
                <Music className="w-3.5 h-3.5" />
                <span>{tUi('explore:soundsLibrary.exploreSoundsLibrary')}</span>
              </button>
            )
          )}
        </div>
      ) : (
        <>
          {(() => {
            const renderSoundCard = (track: GlobalAudioTrackRow) => {
              const isActive = activeTrackId === track.audio_id;
              return (
                <SoundTrackCard
                  key={track.audio_id}
                  track={track}
                  mode={mode}
                  isActiveTrack={isActive}
                  isPlaying={playingId === track.audio_id}
                  isLoadingAudio={audioLoadingId === track.audio_id}
                  isDownloading={downloadingId === track.audio_id}
                  isSaving={savingId === track.audio_id}
                  isReelsExpanded={expandedAudioId === track.audio_id}
                  isLoadingReels={loadingReelsId === track.audio_id}
                  trackReels={reelsByAudioId[track.audio_id] || []}
                  isScrubberOpen={scrubberAudioId === track.audio_id}
                  currentTime={isActive ? currentTime : 0}
                  mediaDuration={isActive ? mediaDuration : 0}
                  isLoopingRange={isActive ? isLoopingRange : false}
                  isPeakFlashing={peakFlashId === track.audio_id}
                  onTogglePlay={handleTogglePlay}
                  onJumpToPeakDrop={handleJumpToPeakDrop}
                  onToggleScrubber={handleToggleScrubber}
                  onSeek={handleSeek}
                  onPlayRange={handlePlayRange}
                  onUpdateLoopBounds={handleUpdateLoopBounds}
                  onStopLoopRange={handleStopLoopRange}
                  onDownloadAudio={handleDownloadAudio}
                  downloadingFormat={downloadingId === track.audio_id ? downloadingFormat : null}
                  onToggleSave={handleToggleSave}
                  onToggleReels={handleToggleReelsForAudio}
                  onSelectReel={onSelectReel}
                  onAdaptSoundInStudio={onAdaptSoundInStudio}
                  onHotspotUpdated={handleHotspotUpdated}
                  onPeakWindowResolved={handlePeakWindowResolved}
                  preferredAudioFormat={preferredAudioFormat}
                />
              );
            };

            if (isDesktop) {
              return (
                <div
                  data-testid="sounds-desktop-masonry"
                  className="grid grid-cols-2 gap-4 items-start"
                >
                  <div className="flex flex-col gap-4 min-w-0">
                    {desktopColumns.left.map(renderSoundCard)}
                  </div>
                  <div className="flex flex-col gap-4 min-w-0">
                    {desktopColumns.right.map(renderSoundCard)}
                  </div>
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 gap-3">
                {visibleTracks.map(renderSoundCard)}
              </div>
            );
          })()}

          {/* Subtle Bottom Prefetch Indicator (only visible if user reaches bottom while fetching or on network error) */}
          {(isLoadingMore || prefetchError) && (
            <div className="pt-2 pb-4 flex items-center justify-center">
              {isLoadingMore ? (
                <div
                  data-testid="sounds-prefetch-spinner"
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#111419]/80 px-3.5 py-1.5 text-[11px] font-mono text-[#A1A1AA]"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                  <span>{tUi('explore:soundsLibrary.loadingMoreTracks')}</span>
                </div>
              ) : prefetchError ? (
                <button
                  type="button"
                  onClick={() => {
                    consecutiveEmptyBatchesRef.current = 0;
                    void loadNextBatch({ ignoreCooldown: true });
                  }}
                  className="text-xs text-[#A1A1AA] hover:text-sky-300 underline underline-offset-4 cursor-pointer transition-colors"
                >{tUi('explore:soundsLibrary.couldnTLoadNextBatchRetry')}{' '}</button>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
};
