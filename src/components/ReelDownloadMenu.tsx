import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Film, Loader2, MoreHorizontal, Music, VolumeX } from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type ReelDownloadOptionMode = 'full' | 'video' | 'audio';

export interface ReelDownloadMenuProps {
  shortcode: string;
  creatorHandle?: string | null;
  variant?: 'card' | 'modal';
  onNotify?: (message: string) => void;
  testIdPrefix?: string;
}

interface DownloadOptionDescriptor {
  mode: ReelDownloadOptionMode;
  label: string;
  subtitle: string;
  loadingLabel: string;
  successLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
  iconColorClass: string;
}

const DOWNLOAD_OPTIONS: readonly DownloadOptionDescriptor[] = [
  {
    mode: 'full',
    label: 'Video + Audio',
    subtitle: 'Original MP4',
    loadingLabel: 'Preparing MP4...',
    successLabel: 'Downloaded Video + Audio (MP4)',
    Icon: Film,
    iconColorClass: 'text-[#38bdf8]',
  },
  {
    mode: 'video',
    label: 'Video Only',
    subtitle: 'Muted MP4 · No sound',
    loadingLabel: 'Preparing MP4...',
    successLabel: 'Downloaded Video Only (Muted MP4)',
    Icon: VolumeX,
    iconColorClass: 'text-[#38BDF8]',
  },
  {
    mode: 'audio',
    label: 'Audio Only',
    subtitle: 'Extracted MP3',
    loadingLabel: 'Extracting Audio...',
    successLabel: 'Downloaded Audio Only',
    Icon: Music,
    iconColorClass: 'text-[#38B27A]',
  },
] as const;

// Shared in-flight guard across card + modal instances to prevent duplicate FFmpeg jobs for the same reel+mode
const inFlightDownloads = new Set<string>();

function sanitizeClientFilenamePart(raw: string | null | undefined, fallback: string): string {
  const cleaned = String(raw || '')
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 40);
  return cleaned || fallback;
}

function buildFallbackFilename(
  creatorHandle: string | null | undefined,
  shortcode: string,
  mode: ReelDownloadOptionMode,
  contentType: string
): string {
  const handle = sanitizeClientFilenamePart(creatorHandle, 'creator');
  const code = sanitizeClientFilenamePart(shortcode, 'reel');
  if (mode === 'video') return `${handle}-${code}-video-only.mp4`;
  if (mode === 'audio') {
    const ext = contentType.toLowerCase().includes('audio/mp4') ? 'm4a' : 'mp3';
    return `${handle}-${code}-audio.${ext}`;
  }
  return `${handle}-${code}.mp4`;
}

function parseContentDispositionFilename(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const quotedMatch = headerValue.match(/filename="([^"]+)"/i);
  if (quotedMatch?.[1]) {
    const sanitized = quotedMatch[1].replace(/[^a-zA-Z0-9._-]/g, '');
    if (sanitized) return sanitized;
  }
  const bareMatch = headerValue.match(/filename=([^;\s]+)/i);
  if (bareMatch?.[1]) {
    const sanitized = bareMatch[1].replace(/[^a-zA-Z0-9._-]/g, '');
    if (sanitized) return sanitized;
  }
  return null;
}

function triggerBrowserBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // Delay revocation for mobile Safari / iOS download handoff reliability
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 30_000);
}

export interface ReelDownloadMenuItemsProps {
  shortcode: string;
  creatorHandle?: string | null;
  onNotify?: (message: string) => void;
  testIdPrefix?: string;
  onDone?: () => void;
}

export const ReelDownloadMenuItems: React.FC<ReelDownloadMenuItemsProps> = ({
  shortcode,
  creatorHandle,
  onNotify,
  testIdPrefix,
  onDone,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [activeMode, setActiveMode] = useState<ReelDownloadOptionMode | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleDownloadClick = useCallback(
    async (e: React.MouseEvent<HTMLButtonElement>, option: DownloadOptionDescriptor) => {
      e.preventDefault();
      e.stopPropagation();

      const key = `${shortcode}:${option.mode}`;
      if (inFlightDownloads.has(key) || activeMode !== null) {
        return;
      }

      inFlightDownloads.add(key);
      setActiveMode(option.mode);

      try {
        const res = await aiFetch(
          `/api/reels/${encodeURIComponent(shortcode)}/download?mode=${option.mode}`,
          { method: 'GET' }
        );

        if (!res.ok) {
          let errorCode = '';
          let serverMessage = '';
          try {
            const payload = (await res.json()) as { error?: string; message?: string };
            errorCode = typeof payload.error === 'string' ? payload.error : '';
            serverMessage = typeof payload.message === 'string' ? payload.message : '';
          } catch {
            // Non-JSON error body
          }

          if (res.status === 422 || errorCode === 'NO_AUDIO_TRACK') {
            onNotify?.(serverMessage || 'This reel has no audio track to extract.');
          } else if (res.status === 429) {
            onNotify?.(
              serverMessage || 'Download queue is busy right now. Please try again in a few seconds.'
            );
          } else {
            onNotify?.(serverMessage || 'Could not download this reel right now. Please try again.');
          }
          return;
        }

        const blob = await res.blob();
        if (!blob || blob.size === 0) {
          onNotify?.(
            option.mode === 'audio'
              ? 'This reel has no audio track to extract.'
              : 'Downloaded file was empty. Please try again.'
          );
          return;
        }

        const contentType = res.headers.get('content-type') || '';
        const filename =
          parseContentDispositionFilename(res.headers.get('content-disposition')) ||
          buildFallbackFilename(creatorHandle, shortcode, option.mode, contentType);

        triggerBrowserBlobDownload(blob, filename);
        const audioTag = contentType.toLowerCase().includes('audio/mp4') ? 'M4A' : 'MP3';
        onNotify?.(
          option.mode === 'audio'
            ? t('explore:reelDownload.downloadedAudio', { format: audioTag })
            : t(`explore:reelDownload.modes.${option.mode}.success`)
        );

        if (mountedRef.current) {
          onDone?.();
        }
      } catch {
        onNotify?.(t('explore:reelDownload.networkError'));
      } finally {
        inFlightDownloads.delete(key);
        if (mountedRef.current) {
          setActiveMode(null);
        }
      }
    },
    [shortcode, creatorHandle, activeMode, onNotify, onDone, t]
  );

  const prefix = testIdPrefix || `reel-card-more-menu-${shortcode}-download`;
  const isDownloading = activeMode !== null;

  return (
    <div className="flex flex-col gap-0.5" data-testid={`${prefix}-section`}>
      <div className="px-2.5 pt-1 pb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8a8f98] select-none">
        {t('explore:reelDownloadMenu.download')}
      </div>
      {DOWNLOAD_OPTIONS.map((option) => {
        const isThisLoading = activeMode === option.mode;
        const Icon = option.Icon;
        return (
          <button
            key={option.mode}
            type="button"
            role="menuitem"
            data-testid={`${prefix}-option-${option.mode}`}
            disabled={isDownloading}
            onClick={(e) => void handleDownloadClick(e, option)}
            className="w-full min-h-[44px] md:min-h-[34px] flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg hover:bg-[#191a1f] active:bg-white/[0.08] text-left transition-colors duration-[110ms] cursor-pointer disabled:opacity-55 disabled:cursor-wait"
          >
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] bg-[#08090a] border border-white/[0.09] shrink-0">
              {isThisLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38bdf8]" />
              ) : (
                <Icon className={`w-3.5 h-3.5 ${option.iconColorClass}`} />
              )}
            </span>
            <span className="min-w-0 flex flex-col leading-tight">
              <span className="font-body text-[12px] font-medium text-[#f7f8f8] truncate">
                {t(`explore:reelDownload.modes.${option.mode}.label`)}
              </span>
              <span className="font-mono text-[10px] text-[#8a8f98] truncate">
                {isThisLoading
                  ? t(`explore:reelDownload.modes.${option.mode}.loading`)
                  : t(`explore:reelDownload.modes.${option.mode}.subtitle`)}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
};

export const ReelDownloadMenu: React.FC<ReelDownloadMenuProps> = ({
  shortcode,
  creatorHandle,
  variant = 'card',
  onNotify,
  testIdPrefix,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Auto-close on outside click/tap, Escape key, or any scroll
  useEffect(() => {
    if (!isOpen) return;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
      }
    };

    const handleScroll = () => {
      setIsOpen(false);
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });

    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isOpen]);

  const handleTriggerClick = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsOpen((prev) => !prev);
  }, []);

  const prefix = testIdPrefix || (variant === 'modal' ? 'modal-reel-download' : `videoradar-more-menu-${shortcode}`);

  const triggerClassName =
    variant === 'modal'
      ? `inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-[8px] md:rounded-[6px] border transition-colors duration-[120ms] cursor-pointer shrink-0 ${
          isOpen
            ? 'bg-[#191a1f] border-[#38bdf8]/70 text-[#f7f8f8]'
            : 'bg-[#08090a] border-white/[0.12] text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.24] hover:bg-white/[0.06]'
        }`
      : `inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:w-7 md:h-7 md:rounded-[6px] md:border transition-colors duration-[120ms] cursor-pointer shrink-0 ${
          isOpen
            ? 'md:bg-[#191a1f] md:border-[#38bdf8]/70 text-[#f7f8f8]'
            : 'md:bg-[#08090a]/85 md:border-white/[0.12] text-[#d0d6e0] md:hover:text-[#f7f8f8] md:hover:border-white/[0.24]'
        }`;

  return (
    <div
      ref={containerRef}
      className="relative shrink-0"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        data-testid={`${prefix}-trigger`}
        onClick={handleTriggerClick}
        aria-label={t('explore:reelDownloadMenu.moreOptions')}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        title={t('explore:reelDownloadMenu.moreOptions')}
        className={triggerClassName}
      >
        {variant === 'card' ? (
          <span
            className={`inline-flex items-center justify-center w-8 h-8 md:w-auto md:h-auto rounded-[8px] md:rounded-none border md:border-0 transition-colors duration-[120ms] ${
              isOpen
                ? 'bg-[#191a1f] border-[#38bdf8]/70 md:bg-transparent'
                : 'bg-[#08090a]/85 border-white/[0.12] md:bg-transparent'
            }`}
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </span>
        ) : (
          <MoreHorizontal className="w-4 h-4" />
        )}
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label={t('explore:reelDownloadMenu.downloadReelOptions')}
          data-testid={`${prefix}-dropdown`}
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-full mt-1.5 z-50 w-[216px] rounded-xl border border-white/[0.12] bg-[#111215] shadow-2xl p-1.5 text-left"
        >
          <ReelDownloadMenuItems
            shortcode={shortcode}
            creatorHandle={creatorHandle}
            testIdPrefix={prefix}
            onNotify={onNotify}
            onDone={() => setIsOpen(false)}
          />
        </div>
      )}
    </div>
  );
};
