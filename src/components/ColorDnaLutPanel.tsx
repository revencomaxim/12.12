import React, { useRef, useState } from 'react';
import { Download, Film, Pipette, Sparkles, Upload } from 'lucide-react';
import {
  ColorDnaProfile,
  FILM_EMULATION_PRESETS,
  colorDnaToCarouselAdjustments,
  extractColorDnaFromPixels,
  generateCube3DLut,
} from '../utils/colorLutUtils';
import { triggerTextFileDownload } from '../utils/nleExportUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { sanitizeDownloadFilename } from '../utils/visualI18nUtils.ts';

interface ColorDnaLutPanelProps {
  onApplyColorDna: (dna: ColorDnaProfile, scope: 'slide' | 'deck') => void;
  activeDnaName?: string | null;
}

export const ColorDnaLutPanel: React.FC<ColorDnaLutPanelProps> = ({
  onApplyColorDna,
  activeDnaName,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [extractedDna, setExtractedDna] = useState<ColorDnaProfile>(() => ({
    name: FILM_EMULATION_PRESETS[0].name,
    ...FILM_EMULATION_PRESETS[0].dna,
    histogram: [22, 40, 58, 72, 85, 92, 88, 76, 68, 54, 48, 42, 35, 28, 18, 12],
  }));
  const [sourceThumb, setSourceThumb] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleUploadReferenceStill = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const sampleCanvas = document.createElement('canvas');
        const w = 160;
        const h = Math.max(90, Math.round((img.height / Math.max(1, img.width)) * w));
        sampleCanvas.width = w;
        sampleCanvas.height = h;
        const ctx = sampleCanvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 32) || 'Film Still Look';
        const dna = extractColorDnaFromPixels(pixels, cleanName);
        setExtractedDna(dna);
        setSourceThumb(dataUrl);
        setStatusMsg(`Extracted Color DNA from "${cleanName}"`);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSelectFilmPreset = (presetId: string) => {
    const preset = FILM_EMULATION_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const nextDna: ColorDnaProfile = {
      name: preset.name,
      ...preset.dna,
      histogram:
        preset.id === 'trix-400'
          ? [72, 60, 46, 38, 32, 30, 34, 44, 52, 60, 68, 78, 86, 74, 50, 32]
          : preset.id === 'cinestill-800t'
            ? [48, 76, 94, 82, 64, 48, 38, 32, 30, 34, 42, 56, 68, 74, 46, 26]
            : [24, 44, 62, 78, 88, 94, 84, 72, 62, 54, 46, 38, 32, 24, 16, 10],
    };
    setExtractedDna(nextDna);
    setSourceThumb(null);
    onApplyColorDna(nextDna, 'slide');
    setStatusMsg(`Applied ${preset.name} (${preset.stockCode})`);
  };

  const handleDownloadCubeLut = () => {
    const cubeContent = generateCube3DLut(extractedDna, 17);
    const slug = sanitizeDownloadFilename(extractedDna.name, 'youtumax-look', 48);
    triggerTextFileDownload(`${slug || 'youtumax-look'}.cube`, cubeContent, 'text/plain;charset=utf-8');
    setStatusMsg(`Downloaded ${slug || 'youtumax-look'}.cube (17×17×17 3D LUT)`);
  };

  const mapped = colorDnaToCarouselAdjustments(extractedDna);

  return (
    <div
      data-testid="color-dna-lut-panel"
      className="p-2.5 rounded-md bg-[#080D11] border border-[#1A2830] space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Film className="w-3.5 h-3.5 text-[#38bdf8]" />
          <span className="text-[11px] font-semibold text-[#F1F5F6]">{t('visual:colorDnaLut.filmStockAmpColorDna')}</span>
          {activeDnaName && (
            <span className="text-[10px] font-mono text-[#2BB3C0]">· {activeDnaName}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleUploadReferenceStill}
            className="hidden"
          />
          <button
            type="button"
            data-testid="extract-color-dna-btn"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17262F] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
          >
            <Pipette className="w-3 h-3 text-[#2BB3C0]" />{t('visual:colorDnaLut.sampleFilmStill')}</button>
          <button
            type="button"
            data-testid="download-cube-lut-btn"
            onClick={handleDownloadCubeLut}
            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded cursor-pointer"
          >
            <Download className="w-3 h-3" />{t('visual:colorDnaLut.exportCubeLut')}</button>
        </div>
      </div>

      {/* Film Stock Presets */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
        {FILM_EMULATION_PRESETS.map((preset) => {
          const isSelected = extractedDna.name === preset.name;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`film-preset-${preset.id}`}
              onClick={() => handleSelectFilmPreset(preset.id)}
              className={`p-1.5 rounded border text-left transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#12222B] border-[#2BB3C0] text-[#F1F5F6]'
                  : 'bg-[#0C1318] border-[#1E2E37] text-[#9EB2BC] hover:border-[#344B57]'
              }`}
            >
              <div className="flex items-center gap-1 mb-1">
                <span
                  className="w-2.5 h-2.5 rounded-full border border-white/15"
                  style={{ backgroundColor: preset.dna.shadowsHex }}
                />
                <span
                  className="w-2.5 h-2.5 rounded-full border border-white/15"
                  style={{ backgroundColor: preset.dna.midtonesHex }}
                />
                <span
                  className="w-2.5 h-2.5 rounded-full border border-white/15"
                  style={{ backgroundColor: preset.dna.highlightsHex }}
                />
              </div>
              <div className="text-[10px] font-semibold truncate">{preset.name}</div>
              <div className="text-[9px] font-mono text-[#6E828E]">{preset.stockCode}</div>
            </button>
          );
        })}
      </div>

      {/* Extracted Color Wheels + Luminance Histogram */}
      <div className="flex flex-wrap items-center gap-3 p-2 rounded bg-[#0B1217] border border-[#1B2B33]">
        {sourceThumb && (
          <img
            src={sourceThumb}
            alt={t('visual:colorDnaLut.sampledFilmStill')}
            className="w-12 h-12 rounded object-cover border border-[#24353F] shrink-0"
          />
        )}
        <div className="flex items-center gap-2.5 shrink-0">
          {[
            { label: 'SHDW', hex: extractedDna.shadowsHex },
            { label: 'MIDS', hex: extractedDna.midtonesHex },
            { label: 'HIGH', hex: extractedDna.highlightsHex },
          ].map((sw) => (
            <div key={sw.label} className="flex flex-col items-center gap-0.5">
              <span
                className="w-6 h-6 rounded border border-white/20 shadow-inner"
                style={{ backgroundColor: sw.hex }}
                title={`${sw.label}: ${sw.hex}`}
              />
              <span className="text-[8px] font-mono text-[#7D939E]">{sw.label}</span>
            </div>
          ))}
        </div>

        {/* 16-bin Luminance Histogram */}
        <div className="flex-1 min-w-[110px] h-9 flex items-end gap-[2px] px-1.5 py-1 rounded bg-[#070B0E] border border-[#18252C]">
          {extractedDna.histogram.map((val, idx) => (
            <div
              key={idx}
              className="flex-1 rounded-t-sm"
              style={{
                height: `${Math.max(8, val)}%`,
                backgroundColor:
                  idx < 5
                    ? extractedDna.shadowsHex
                    : idx < 11
                      ? '#2BB3C0'
                      : extractedDna.highlightsHex,
              }}
            />
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="apply-color-dna-slide-btn"
            onClick={() => {
              onApplyColorDna(extractedDna, 'slide');
              setStatusMsg(`Applied "${extractedDna.name}" to active slide`);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />{t('visual:colorDnaLut.slide')}</button>
          <button
            type="button"
            data-testid="apply-color-dna-deck-btn"
            onClick={() => {
              onApplyColorDna(extractedDna, 'deck');
              setStatusMsg(`Applied "${extractedDna.name}" across entire deck`);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-[#7DE3ED] bg-[#10242D] hover:bg-[#173340] border border-[#2BB3C0]/50 rounded cursor-pointer"
          >
            <Upload className="w-3 h-3" />{t('visual:colorDnaLut.allSlides')}</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#7D939E]">
        <span>{t('visual:colorDnaLut.contrast')}{mapped.contrast}{t('visual:colorDnaLut.sat')}{' '}{mapped.saturation}{t('visual:colorDnaLut.halo')}{' '}{mapped.halation}{t('visual:colorDnaLut.grain')}{' '}{mapped.grain}%
        </span>
        {statusMsg && <span className="text-[#2BB3C0]">{statusMsg}</span>}
      </div>
    </div>
  );
};
