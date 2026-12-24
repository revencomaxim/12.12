import React, { useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import { Film, ImagePlus, Loader2, MapPin, Sparkles, Trash2, X } from 'lucide-react';
import { SceneLocation } from '../types/script';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface LocationScannerModalProps {
  ecoMode: boolean;
  onSaveLocation: (location: SceneLocation) => void;
  onClose: () => void;
}

interface CapturedFrame {
  id: string;
  base64: string;
  mimeType: string;
  previewUrl: string;
  label: string;
}

async function compressImageFileToJpeg(file: File): Promise<CapturedFrame> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });

  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  const outUrl = canvas.toDataURL('image/jpeg', 0.78);
  return {
    id: `frame-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    base64: outUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
    previewUrl: outUrl,
    label: file.name.slice(0, 24),
  };
}

async function extractVideoKeyframes(file: File, count = 5): Promise<CapturedFrame[]> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Could not decode walkthrough video clip.'));
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
    const frames: CapturedFrame[] = [];
    const maxDim = 840;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth || 640, video.videoHeight || 640));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((video.videoWidth || 640) * scale));
    canvas.height = Math.max(1, Math.round((video.videoHeight || 360) * scale));
    const ctx = canvas.getContext('2d');

    for (let i = 0; i < count; i++) {
      const targetTime = Math.min(duration - 0.1, ((i + 0.5) / count) * duration);
      video.currentTime = Math.max(0, targetTime);
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
      });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
      const outUrl = canvas.toDataURL('image/jpeg', 0.76);
      frames.push({
        id: `vframe-${Date.now()}-${i}`,
        base64: outUrl.split(',')[1] || '',
        mimeType: 'image/jpeg',
        previewUrl: outUrl,
        label: `Clip ${Math.round(targetTime)}s`,
      });
    }
    return frames;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const LocationScannerModal: React.FC<LocationScannerModalProps> = ({
  ecoMode,
  onSaveLocation,
  onClose,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [locationName, setLocationName] = useState('');
  const [frames, setFrames] = useState<CapturedFrame[]>([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scannedLocation, setScannedLocation] = useState<SceneLocation | null>(null);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setIsExtracting(true);
    try {
      const incoming: CapturedFrame[] = [];
      for (const file of Array.from(fileList)) {
        if (frames.length + incoming.length >= 6) break;
        if (file.type.startsWith('video/')) {
          const remaining = Math.max(1, 6 - (frames.length + incoming.length));
          const extracted = await extractVideoKeyframes(file, Math.min(5, remaining));
          incoming.push(...extracted);
        } else if (file.type.startsWith('image/')) {
          const compressed = await compressImageFileToJpeg(file);
          incoming.push(compressed);
        }
      }
      setFrames((prev) => [...prev, ...incoming].slice(0, 6));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read uploaded media.');
    } finally {
      setIsExtracting(false);
      e.target.value = '';
    }
  };

  const handleScanWithAi = async () => {
    if (frames.length === 0) {
      setError('Upload at least 1 location photo or short walkthrough clip first.');
      return;
    }
    setError(null);
    setIsScanning(true);
    try {
      const resp = await aiFetch('/api/scenes/scan-location', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locationName: locationName.trim(),
          ecoMode,
          images: frames.map((f) => ({ base64: f.base64, mimeType: f.mimeType })),
        }),
      });
      const data = (await resp.json()) as { location?: SceneLocation; error?: string };
      if (!resp.ok || !data.location) {
        throw new Error(data.error || 'Could not analyze this location.');
      }
      setScannedLocation(data.location);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to scan location.');
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="location-scanner-modal" onForceClose={onClose} lockScroll>
    <div
      data-testid="location-scanner-modal"
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/80 flex items-center justify-center p-4`}
    >
      <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-2xl border border-zinc-800 bg-[#0d0d10] overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.15em] text-zinc-400">{t('visual:locationScanner.aiArchitecturalLocationScanner')}</p>
            <h2 className="text-base font-semibold text-white mt-0.5">{t('visual:locationScanner.mapAnyNewGymStudio')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            aria-label={t('visual:locationScanner.closeLocationScanner')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">{t('visual:locationScanner.locationNameBrandFree')}</label>
            <input
              type="text"
              value={locationName}
              onChange={(e) => setLocationName(e.target.value)}
              placeholder={t('visual:locationScanner.eGRooftopParkingDeck')}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-zinc-500 focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-950/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-white">{t('visual:locationScanner.upload16PhotosOr')}</p>
                <p className="text-xs text-zinc-400 mt-0.5">{t('visual:locationScanner.videoClipsAutomaticallyExtract5')}</p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors cursor-pointer">
                {isExtracting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImagePlus className="w-4 h-4" />
                )}
                <span>{isExtracting ? t('visual:auto.extractingFrames') : t('visual:auto.choosePhotosClip')}</span>
                <input
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  onChange={handleFilesSelected}
                  className="hidden"
                />
              </label>
            </div>

            {frames.length > 0 && (
              <div className="mt-4 grid grid-cols-3 sm:grid-cols-6 gap-2">
                {frames.map((frame) => (
                  <div
                    key={frame.id}
                    className="relative group rounded-lg overflow-hidden border border-zinc-800 bg-black aspect-square"
                  >
                    <img
                      src={frame.previewUrl}
                      alt={frame.label}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setFrames((prev) => prev.filter((f) => f.id !== frame.id))}
                      className="absolute top-1 right-1 p-1 rounded bg-black/80 text-zinc-300 hover:text-white cursor-pointer"
                      aria-label={t('visual:locationScanner.removeFrame')}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-red-900/60 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {scannedLocation && (
            <div className="rounded-xl border border-zinc-700 bg-[#121216] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-mono uppercase tracking-wider text-sky-300">{t('visual:locationScanner.mapped3dFloorplanPreview')}</p>
                  <h3 className="text-sm font-semibold text-white mt-0.5">
                    {scannedLocation.name} · {scannedLocation.zones.length}{t('visual:locationScanner.zones')}</h3>
                </div>
                <span className="text-xs font-mono text-zinc-400">
                  {scannedLocation.floors}{' '}{t('visual:locationScanner.floor')}{scannedLocation.floors > 1 ? 's' : ''}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {scannedLocation.zones.map((z) => (
                  <div
                    key={z.id}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                      <MapPin className="w-3.5 h-3.5 text-zinc-400" />
                      <span>{z.name}</span>
                      <span className="text-[10px] font-mono text-zinc-500 ml-auto">F{z.floor}</span>
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-1 line-clamp-2">{z.lightingProfile}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-zinc-800 bg-[#09090b] flex items-center justify-between gap-3">
          <div className="text-xs text-zinc-400 flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5" />
            <span>{t('visual:locationScanner.zeroBrandingSyncsStraightTo')}</span>
          </div>
          <div className="flex items-center gap-2">
            {!scannedLocation ? (
              <button
                type="button"
                onClick={handleScanWithAi}
                disabled={isScanning || frames.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-40 transition-colors cursor-pointer"
              >
                {isScanning ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{isScanning ? t('visual:auto.mappingSpace') : t('visual:auto.analyzeMap3dZones')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onSaveLocation(scannedLocation);
                  onClose();
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-[#ffffff] px-4 py-2 text-xs font-semibold text-black hover:bg-[#e5e7eb] transition-colors cursor-pointer"
              >{t('visual:locationScanner.saveOpenOn3dMap')}</button>
            )}
          </div>
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};
