import React from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FolderHeart,
  ImagePlus,
  Layers,
  Palette,
  Plus,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  buildBrandKitTastePack,
  CURATED_FONTS,
  DEFAULT_GRADE,
  GRAPHIC_OVERLAY_CATALOG,
  UNIVERSAL_TASTE_PACKS,
} from './tastePacks';
import {
  getPhotoSlotCount,
  type ColorGradeSettings,
  type CuratedFontId,
  type GraphicOverlayKind,
  type GraphicOverlayLayer,
  type TastePackId,
  type TextLayer,
  type TextLayerRole,
  type VisualKitSummary,
  type VisualLayoutMode,
  type VisualSlide,
} from './types';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';

export type InspectorTab = 'taste' | 'grade' | 'graphics' | 'type';

interface VisualStudioInspectorProps {
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  slide: VisualSlide;
  visualKit?: VisualKitSummary | null;
  activeLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  onApplyTastePack: (packId: TastePackId) => void;
  onChangeLayoutMode: (mode: VisualLayoutMode) => void;
  onUploadPhotoSlot: (slotIndex: number, file: File) => void;
  onClearPhotoSlot: (slotIndex: number) => void;
  onUpdatePhotoSlot: (
    slotIndex: number,
    patch: { offsetX?: number; offsetY?: number; zoom?: number }
  ) => void;
  onOpenImageNotesPicker: (slotIndex: number) => void;
  onUpdateGrade: (patch: Partial<ColorGradeSettings>) => void;
  onResetGrade: () => void;
  onAddGraphic: (kind: GraphicOverlayKind) => void;
  onUpdateGraphic: (id: string, patch: Partial<GraphicOverlayLayer>) => void;
  onDeleteGraphic: (id: string) => void;
  onAddText: (role: TextLayerRole) => void;
  onUpdateText: (id: string, patch: Partial<TextLayer>) => void;
  onDeleteText: (id: string) => void;
}

const GRADE_SLIDERS: Array<{
  key: keyof ColorGradeSettings;
  label: string;
  min: number;
  max: number;
}> = [
  { key: 'exposure', label: 'Exposure', min: -50, max: 50 },
  { key: 'contrast', label: 'Contrast', min: -50, max: 50 },
  { key: 'highlightsShadows', label: 'Highlights / Shadows', min: -50, max: 50 },
  { key: 'warmth', label: 'Warmth', min: -50, max: 50 },
  { key: 'matteLift', label: 'Matte Lift', min: 0, max: 60 },
  { key: 'saturation', label: 'Saturation', min: -60, max: 60 },
  { key: 'vignette', label: 'Vignette', min: 0, max: 85 },
  { key: 'filmGrain', label: '35mm Film Grain', min: 0, max: 65 },
  { key: 'halation', label: 'Halation / Glow', min: 0, max: 60 },
  { key: 'readabilityScrim', label: 'Readability Scrim', min: 0, max: 85 },
];

const LAYOUT_OPTIONS: Array<{ id: VisualLayoutMode; label: string; desc: string }> = [
  { id: 'single', label: '1-Up Full', desc: 'Full bleed' },
  { id: 'split', label: '2-Up Split', desc: 'Before / After' },
  { id: 'contact3', label: '3-Frame', desc: 'Contact sheet' },
  { id: 'polaroid', label: 'Cinema Matte', desc: 'Gallery frame' },
];

export const VisualStudioInspector: React.FC<VisualStudioInspectorProps> = ({
  activeTab,
  onChangeTab,
  slide,
  visualKit,
  activeLayerId,
  onSelectLayer,
  onApplyTastePack,
  onChangeLayoutMode,
  onUploadPhotoSlot,
  onClearPhotoSlot,
  onUpdatePhotoSlot,
  onOpenImageNotesPicker,
  onUpdateGrade,
  onResetGrade,
  onAddGraphic,
  onUpdateGraphic,
  onDeleteGraphic,
  onAddText,
  onUpdateText,
  onDeleteText,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  const brandPack = buildBrandKitTastePack(visualKit);
  const slotCount = getPhotoSlotCount(slide.layoutMode);

  const colorSwatches = [
    brandPack.accentColor,
    brandPack.swatchHex[1],
    '#F8FAFC',
    '#38bdf8',
    '#38BDF8',
    '#A3E635',
    '#EF4444',
    '#7dd3fc',
    '#0B0E11',
  ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

  const selectedGraphic =
    slide.graphics.find((g) => g.id === activeLayerId) || slide.graphics[slide.graphics.length - 1] || null;
  const selectedText =
    slide.texts.find((t) => t.id === activeLayerId) || slide.texts[0] || null;

  const tabs: Array<{ id: InspectorTab; label: string; icon: React.ReactNode }> = [
    { id: 'taste', label: tVis('visual:inspector.tabs.taste'), icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'grade', label: tVis('visual:inspector.tabs.grade'), icon: <Sliders className="w-3.5 h-3.5" /> },
    { id: 'graphics', label: tVis('visual:inspector.tabs.graphics'), icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'type', label: tVis('visual:inspector.tabs.type'), icon: <Type className="w-3.5 h-3.5" /> },
  ];

  return (
    <aside
      data-testid="visual-studio-inspector"
      className="w-full lg:w-[370px] xl:w-[392px] shrink-0 bg-[#10151C] border border-white/[0.08] rounded-xl flex flex-col overflow-hidden"
    >
      {/* Inspector Tab Bar */}
      <div
        role="tablist"
        aria-label={tVis('visual:inspector.visualStudioToolPillars')}
        className="grid grid-cols-4 border-b border-white/[0.08] bg-[#0C1016] p-1 gap-1"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`vs-tab-${tab.id}`}
              onClick={() => onChangeTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 py-2 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1A232E] text-[#F5F7FA] border border-[#38bdf8]/45'
                  : 'text-[#8B9AA8] hover:text-[#DCE4EC] hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Panel Body (single native scroll flow on < lg; dvh-bounded on lg+) */}
      <div
        data-testid="vs-inspector-body"
        className="p-3.5 space-y-4 lg:overflow-y-auto lg:max-h-[calc(100dvh-220px)]"
      >
        {/* ======================== PILLAR 1: TASTE & MEDIA ======================== */}
        {activeTab === 'taste' && (
          <>
            {/* Media Slots */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#92A3B2]">{tVis('visual:inspector.photoAmpLayout')}{tVis('visual:plurals.slots', { count: slotCount })})
                </h3>
                <span className="text-[10px] font-mono text-[#6F8090] text-right">
                  <span className="hidden md:inline [@media(pointer:coarse)]:hidden">{tVis('visual:inspector.dropOrCmdV')}</span>
                  <span className="md:hidden [@media(pointer:coarse)]:inline">{tVis('visual:inspector.tapFrameToUploadOr')}</span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {LAYOUT_OPTIONS.map((opt) => {
                  const selected = slide.layoutMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`vs-layout-${opt.id}`}
                      onClick={() => onChangeLayoutMode(opt.id)}
                      className={`text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#1A232E] border-[#38bdf8]/65 text-[#F5F7FA]'
                          : 'bg-[#0C1016] border-white/[0.07] text-[#9BAAB8] hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="text-xs font-semibold leading-tight">{tVis(`visual:layouts.${opt.id}.label`)}</div>
                      <div className="text-[10px] text-[#7D8E9E] mt-0.5">{tVis(`visual:layouts.${opt.id}.desc`)}</div>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 pt-1">
                {Array.from({ length: slotCount }).map((_, idx) => {
                  const slot = slide.photos[idx];
                  const hasPhoto = Boolean(slot?.src);
                  return (
                    <div
                      key={idx}
                      className="rounded-lg bg-[#0B0F14] border border-white/[0.08] p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-[#9FB0BF] truncate">{tVis('visual:inspector.frame')}{' '}{idx + 1}
                          {slot?.label ? ` · ${slot.label}` : ''}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <label className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2 py-1.5 md:py-1 rounded-md bg-[#18212C] hover:bg-[#222F3E] border border-white/[0.10] text-xs md:text-[11px] font-medium text-[#E6EDF3] cursor-pointer">
                            <Upload className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#38bdf8]" />
                            <span>{hasPhoto ? tVis('visual:videoAnalyzer.replace') : tVis('visual:photoCarousel.upload')}</span>
                            <input
                              type="file"
                              accept="image/*"
                              data-testid={`vs-photo-upload-slot-${idx}`}
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) onUploadPhotoSlot(idx, file);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            data-testid={`vs-pick-image-note-slot-${idx}`}
                            onClick={() => onOpenImageNotesPicker(idx)}
                            className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2 py-1.5 md:py-1 rounded-md bg-[#131B24] hover:bg-[#1C2836] border border-white/[0.09] text-xs md:text-[11px] font-medium text-[#B8C7D6] cursor-pointer"
                            title={tVis('visual:inspector.pickFromImageNotes')}
                          >
                            <FolderHeart className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#2BB3C0]" />
                            <span>{tVis('visual:inspector.notes')}</span>
                          </button>
                          {hasPhoto && (
                            <button
                              type="button"
                              aria-label={tVis('visual:auto.removeFramePhoto', { v1: idx + 1 })}
                              onClick={() => onClearPhotoSlot(idx)}
                              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1 rounded-md text-[#8A99A8] hover:text-red-300 hover:bg-red-500/10 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {hasPhoto && (
                        <div className="grid grid-cols-3 gap-2 pt-0.5">
                          <label className="space-y-0.5">
                            <span className="flex justify-between text-[10px] font-mono text-[#7F90A0]">
                              <span>{tVis('visual:inspector.zoom')}</span>
                              <span>{(slot.zoom || 1).toFixed(2)}x</span>
                            </span>
                            <input
                              type="range"
                              min={1}
                              max={2.4}
                              step={0.05}
                              value={slot.zoom || 1}
                              onChange={(e) =>
                                onUpdatePhotoSlot(idx, { zoom: Number(e.target.value) })
                              }
                              className="w-full accent-[#38bdf8]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="flex justify-between text-[10px] font-mono text-[#7F90A0]">
                              <span>{tVis('visual:inspector.panX')}</span>
                              <span>{Math.round((slot.offsetX || 0) * 100)}</span>
                            </span>
                            <input
                              type="range"
                              min={-1}
                              max={1}
                              step={0.05}
                              value={slot.offsetX || 0}
                              onChange={(e) =>
                                onUpdatePhotoSlot(idx, { offsetX: Number(e.target.value) })
                              }
                              className="w-full accent-[#38bdf8]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="flex justify-between text-[10px] font-mono text-[#7F90A0]">
                              <span>{tVis('visual:inspector.panY')}</span>
                              <span>{Math.round((slot.offsetY || 0) * 100)}</span>
                            </span>
                            <input
                              type="range"
                              min={-1}
                              max={1}
                              step={0.05}
                              value={slot.offsetY || 0}
                              onChange={(e) =>
                                onUpdatePhotoSlot(idx, { offsetY: Number(e.target.value) })
                              }
                              className="w-full accent-[#38bdf8]"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Creator DNA Brand Kit */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#92A3B2]">{tVis('visual:inspector.creatorDnaKit')}</h3>
                <span className="text-[10px] font-mono text-[#22c55e]">{tVis('visual:inspector.autoSynced')}</span>
              </div>
              <button
                type="button"
                data-testid="vs-pack-brand-kit"
                onClick={() => onApplyTastePack('brand-kit')}
                className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2.5 ${
                  slide.tastePackId === 'brand-kit'
                    ? 'bg-[#191a1f] border-[#38bdf8] text-[#F5F7FA]'
                    : 'bg-[#0C1016] border-white/[0.08] text-[#D7E2E7] hover:border-white/[0.18]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" />
                    <span>{tVis('visual:tastePacks.brand-kit.name')}</span>
                  </div>
                  <p className="text-[11px] text-[#8A9AA8] truncate mt-0.5">{tVis('visual:tastePacks.brand-kit.tagline')}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {brandPack.swatchHex.map((hex, i) => (
                    <span
                      key={i}
                      className="w-4 h-4 rounded-sm border border-white/20"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </button>
            </section>

            {/* 6 Universal Taste Packs */}
            <section className="space-y-2">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#92A3B2]">{tVis('visual:inspector.k6UniversalTastePacks')}</h3>
              <div className="grid grid-cols-1 gap-1.5">
                {UNIVERSAL_TASTE_PACKS.map((pack) => {
                  const selected = slide.tastePackId === pack.id;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      data-testid={`vs-pack-${pack.id}`}
                      onClick={() => onApplyTastePack(pack.id)}
                      className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2.5 ${
                        selected
                          ? 'bg-[#18222D] border-[#38bdf8]/80 text-[#F8FAFC]'
                          : 'bg-[#0C1016] border-white/[0.07] text-[#D7E2E7] hover:border-white/[0.18]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">{tVis(`visual:tastePacks.${pack.id}.name`)}</div>
                        <p className="text-[11px] text-[#8394A4] leading-snug mt-0.5">
                          {tVis(`visual:tastePacks.${pack.id}.tagline`)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {pack.swatchHex.map((hex, i) => (
                          <span
                            key={i}
                            className="w-3.5 h-3.5 rounded-sm border border-white/20"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {/* ======================== PILLAR 2: COLOR, TONE & FILM ======================== */}
        {activeTab === 'grade' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#92A3B2]">{tVis('visual:inspector.colorToneAmpFilmEngine')}</h3>
              <button
                type="button"
                onClick={onResetGrade}
                className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-2.5 md:px-1.5 text-xs md:text-[11px] text-[#9EB0C0] hover:text-[#F5F7FA] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 md:w-3 md:h-3" />
                <span>{tVis('visual:inspector.neutral')}</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {GRADE_SLIDERS.map((slider) => {
                const value = slide.grade[slider.key];
                const isDefault = value === DEFAULT_GRADE[slider.key];
                return (
                  <label key={slider.key} className="block space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#C8D4DF] font-medium">{slider.label}</span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          isDefault ? 'text-[#6D7E8F]' : 'text-[#38bdf8]'
                        }`}
                      >
                        {value > 0 && slider.min < 0 ? `+${value}` : value}
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid={`vs-grade-${slider.key}`}
                      min={slider.min}
                      max={slider.max}
                      step={1}
                      value={value}
                      onChange={(e) =>
                        onUpdateGrade({ [slider.key]: Number(e.target.value) })
                      }
                      className="w-full accent-[#38bdf8] h-1.5 bg-[#1D2733] rounded-lg cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>
          </section>
        )}

        {/* ======================== PILLAR 3: PRECISION GRAPHICS ======================== */}
        {activeTab === 'graphics' && (
          <div className="space-y-4">
            <section className="space-y-2">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#92A3B2]">{tVis('visual:inspector.addPrecisionVectorOverlay')}</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {GRAPHIC_OVERLAY_CATALOG.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    data-testid={`vs-add-graphic-${item.kind}`}
                    onClick={() => onAddGraphic(item.kind)}
                    className="text-left px-2.5 py-2 rounded-lg bg-[#0C1016] hover:bg-[#161F2A] border border-white/[0.08] hover:border-[#38bdf8]/50 transition-colors cursor-pointer"
                  >
                    <div className="text-[11px] font-semibold text-[#EDF2F7] flex items-center justify-between gap-1">
                      <span className="truncate">{item.label}</span>
                      <Plus className="w-3 h-3 text-[#38bdf8] shrink-0" />
                    </div>
                    <div className="text-[10px] text-[#78899A] truncate mt-0.5">
                      {item.shortDesc}
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* Active Graphic Layers */}
            <section className="space-y-2">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#92A3B2]">{tVis('visual:inspector.activeOverlays')}{slide.graphics.length})
              </h3>
              {slide.graphics.length === 0 ? (
                <p className="text-xs text-[#738494] bg-[#0B0F14] border border-white/[0.06] rounded-lg p-3">{tVis('visual:inspector.tapAnyOverlayAboveTo')}</p>
              ) : (
                <div className="space-y-1.5">
                  {slide.graphics.map((gfx) => {
                    const isSelected = selectedGraphic?.id === gfx.id;
                    const meta = GRAPHIC_OVERLAY_CATALOG.find((c) => c.kind === gfx.kind);
                    return (
                      <div
                        key={gfx.id}
                        onClick={() => onSelectLayer(gfx.id)}
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                          isSelected
                            ? 'bg-[#18222E] border-[#38bdf8]/70 text-[#F8FAFC]'
                            : 'bg-[#0C1016] border-white/[0.07] text-[#B8C6D4]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                            style={{ backgroundColor: gfx.color }}
                          />
                          <span className="text-xs font-medium truncate">
                            {meta?.label || gfx.kind}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label={tVis('visual:inspector.toggleVisibility')}
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateGraphic(gfx.id, { visible: !gfx.visible });
                            }}
                            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1 rounded hover:bg-white/[0.07] text-[#8E9FAD] cursor-pointer"
                          >
                            {gfx.visible ? (
                              <Eye className="w-4 h-4 md:w-3.5 md:h-3.5" />
                            ) : (
                              <EyeOff className="w-4 h-4 md:w-3.5 md:h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={tVis('visual:inspector.deleteOverlay')}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteGraphic(gfx.id);
                            }}
                            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1 rounded hover:bg-red-500/15 text-[#8E9FAD] hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Selected Graphic Properties */}
            {selectedGraphic && (
              <section className="rounded-lg bg-[#0B0F14] border border-white/[0.08] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#38bdf8]">{tVis('visual:inspector.customizeSelected')}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateGraphic(selectedGraphic.id, { flipX: !selectedGraphic.flipX })
                    }
                    className={`inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2 py-1.5 md:py-1 rounded text-xs md:text-[11px] border cursor-pointer ${
                      selectedGraphic.flipX
                        ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                        : 'bg-[#141C25] border-white/[0.08] text-[#B8C6D4]'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                    <span>{tVis('visual:inspector.flipH')}</span>
                  </button>
                </div>

                {/* Color swatches */}
                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-[#7E90A0]">{tVis('visual:inspector.color')}</span>
                  <div className="flex flex-wrap items-center gap-1 md:gap-1.5">
                    {colorSwatches.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={tVis('visual:auto.color', { v1: hex })}
                        onClick={() => onUpdateGraphic(selectedGraphic.id, { color: hex })}
                        className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 cursor-pointer"
                      >
                        <span
                          className={`w-7 h-7 md:w-6 md:h-6 rounded-md border block ${
                            selectedGraphic.color.toLowerCase() === hex.toLowerCase()
                              ? 'border-white ring-2 ring-[#38bdf8]'
                              : 'border-white/20'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Editable label/sublabel for HUD, Timestamp, Callout, Stat Bar, Film, Polaroid */}
                {selectedGraphic.label !== undefined && (
                  <label className="block space-y-1">
                    <span className="text-[10px] font-mono uppercase text-[#7E90A0]">{tVis('visual:inspector.label')}</span>
                    <input
                      type="text"
                      value={selectedGraphic.label || ''}
                      onChange={(e) =>
                        onUpdateGraphic(selectedGraphic.id, { label: e.target.value })
                      }
                      className="w-full rounded-md bg-[#111821] border border-white/[0.12] px-2.5 py-1.5 text-xs text-[#F5F7FA] outline-none focus:border-[#38bdf8]"
                    />
                  </label>
                )}

                {selectedGraphic.sublabel !== undefined && (
                  <label className="block space-y-1">
                    <span className="text-[10px] font-mono uppercase text-[#7E90A0]">{tVis('visual:inspector.secondaryText')}</span>
                    <input
                      type="text"
                      value={selectedGraphic.sublabel || ''}
                      onChange={(e) =>
                        onUpdateGraphic(selectedGraphic.id, { sublabel: e.target.value })
                      }
                      className="w-full rounded-md bg-[#111821] border border-white/[0.12] px-2.5 py-1.5 text-xs text-[#F5F7FA] outline-none focus:border-[#38bdf8]"
                    />
                  </label>
                )}

                {selectedGraphic.kind === 'stat-bar' && (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] font-mono text-[#90A2B2]">
                      <span>{tVis('visual:inspector.metricFill')}</span>
                      <span>{selectedGraphic.metricValue ?? 84}%</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      value={selectedGraphic.metricValue ?? 84}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        onUpdateGraphic(selectedGraphic.id, {
                          metricValue: v,
                          sublabel: `${v}%`,
                        });
                      }}
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[10px] font-mono text-[#8A9AA8]">
                      <span>{tVis('visual:inspector.scale')}</span>
                      <span>{selectedGraphic.scale.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={selectedGraphic.scale}
                      onChange={(e) =>
                        onUpdateGraphic(selectedGraphic.id, { scale: Number(e.target.value) })
                      }
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between text-[10px] font-mono text-[#8A9AA8]">
                      <span>{tVis('visual:inspector.opacity')}</span>
                      <span>{Math.round(selectedGraphic.opacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.02}
                      value={selectedGraphic.opacity}
                      onChange={(e) =>
                        onUpdateGraphic(selectedGraphic.id, { opacity: Number(e.target.value) })
                      }
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between text-[10px] font-mono text-[#8A9AA8]">
                      <span>{tVis('visual:inspector.stroke')}</span>
                      <span>{selectedGraphic.strokeWidth}{tVis('visual:inspector.px')}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={16}
                      step={1}
                      value={selectedGraphic.strokeWidth}
                      onChange={(e) =>
                        onUpdateGraphic(selectedGraphic.id, {
                          strokeWidth: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between text-[10px] font-mono text-[#8A9AA8]">
                      <span>{tVis('visual:inspector.rotate')}</span>
                      <span>{selectedGraphic.rotation}°</span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={selectedGraphic.rotation}
                      onChange={(e) =>
                        onUpdateGraphic(selectedGraphic.id, { rotation: Number(e.target.value) })
                      }
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>
                </div>
              </section>
            )}
          </div>
        )}

        {/* ======================== PILLAR 4: PRO TYPOGRAPHY ======================== */}
        {activeTab === 'type' && (
          <div className="space-y-4">
            {/* Add text role buttons */}
            <section className="space-y-2">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#92A3B2]">{tVis('visual:inspector.addTypographyLayer')}</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { role: 'headline', label: '+ Headline' },
                    { role: 'subhead', label: '+ Subhead' },
                    { role: 'tag', label: '+ Tag / Stamp' },
                    { role: 'cta-pill', label: '+ CTA Pill' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.role}
                    type="button"
                    data-testid={`vs-add-text-${item.role}`}
                    onClick={() => onAddText(item.role)}
                    className="min-h-[44px] md:min-h-0 px-2.5 py-2 md:py-1.5 rounded-lg bg-[#0C1016] hover:bg-[#17212C] border border-white/[0.08] hover:border-[#38bdf8]/50 text-xs font-medium text-[#E2E8F0] cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Layer Selector */}
            <section className="space-y-1.5">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#92A3B2]">{tVis('visual:inspector.textLayers')}{slide.texts.length})
              </h3>
              {slide.texts.map((layer) => {
                const isSelected = selectedText?.id === layer.id;
                return (
                  <div
                    key={layer.id}
                    onClick={() => onSelectLayer(layer.id)}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                      isSelected
                        ? 'bg-[#18222E] border-[#38bdf8]/70 text-[#F8FAFC]'
                        : 'bg-[#0C1016] border-white/[0.07] text-[#B6C5D3]'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="text-[10px] font-mono uppercase text-[#38bdf8] mr-1.5">
                        {layer.role}
                      </span>
                      <span className="text-xs truncate">{layer.text || '(empty)'}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={tVis('visual:inspector.toggleTextLayerVisibility')}
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateText(layer.id, { visible: !layer.visible });
                        }}
                        className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1 rounded hover:bg-white/[0.07] text-[#8E9FAD] cursor-pointer"
                      >
                        {layer.visible ? (
                          <Eye className="w-4 h-4 md:w-3.5 md:h-3.5" />
                        ) : (
                          <EyeOff className="w-4 h-4 md:w-3.5 md:h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={tVis('visual:inspector.deleteTextLayer')}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteText(layer.id);
                        }}
                        className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1 rounded hover:bg-red-500/15 text-[#8E9FAD] hover:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>

            {/* Selected Text Controls */}
            {selectedText && (
              <section className="rounded-lg bg-[#0B0F14] border border-white/[0.08] p-3 space-y-3">
                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase text-[#7E90A0]">{tVis('visual:inspector.copy')}</span>
                  <textarea
                    rows={2}
                    data-testid="vs-active-text-input"
                    value={selectedText.text}
                    onChange={(e) => onUpdateText(selectedText.id, { text: e.target.value })}
                    className="w-full rounded-md bg-[#111821] border border-white/[0.12] px-2.5 py-1.5 text-xs text-[#F5F7FA] outline-none focus:border-[#38bdf8] resize-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase text-[#7E90A0]">{tVis('visual:inspector.font')}</span>
                  <select
                    data-testid="vs-font-select"
                    value={selectedText.fontId}
                    onChange={(e) =>
                      onUpdateText(selectedText.id, {
                        fontId: e.target.value as CuratedFontId,
                      })
                    }
                    className="w-full rounded-md bg-[#111821] border border-white/[0.12] px-2.5 py-2 md:py-1.5 min-h-[44px] md:min-h-0 text-xs text-[#F5F7FA] outline-none focus:border-[#38bdf8]"
                  >
                    {CURATED_FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label} · {f.category}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Alignment + Style toggles */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['left', 'center', 'right'] as const).map((align) => (
                    <button
                      key={align}
                      type="button"
                      aria-label={tVis('visual:auto.align', { v1: align })}
                      onClick={() => onUpdateText(selectedText.id, { align })}
                      className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 rounded-md border cursor-pointer ${
                        selectedText.align === align
                          ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#F5F7FA]'
                          : 'bg-[#121A23] border-white/[0.08] text-[#8E9FAD]'
                      }`}
                    >
                      {align === 'left' ? (
                        <AlignLeft className="w-4 h-4 md:w-3.5 md:h-3.5" />
                      ) : align === 'center' ? (
                        <AlignCenter className="w-4 h-4 md:w-3.5 md:h-3.5" />
                      ) : (
                        <AlignRight className="w-4 h-4 md:w-3.5 md:h-3.5" />
                      )}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateText(selectedText.id, { uppercase: !selectedText.uppercase })
                    }
                    className={`min-h-[44px] md:min-h-0 px-3 md:px-2 py-1.5 md:py-1 rounded-md text-xs md:text-[11px] font-mono border cursor-pointer ${
                      selectedText.uppercase
                        ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                        : 'bg-[#121A23] border-white/[0.08] text-[#9EB0C0]'
                    }`}
                  >{tVis('visual:inspector.aa')}</button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateText(selectedText.id, { shadow: !selectedText.shadow })
                    }
                    className={`min-h-[44px] md:min-h-0 px-3 md:px-2 py-1.5 md:py-1 rounded-md text-xs md:text-[11px] border cursor-pointer ${
                      selectedText.shadow
                        ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                        : 'bg-[#121A23] border-white/[0.08] text-[#9EB0C0]'
                    }`}
                  >{tVis('visual:inspector.shadow')}</button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateText(selectedText.id, { outline: !selectedText.outline })
                    }
                    className={`min-h-[44px] md:min-h-0 px-3 md:px-2 py-1.5 md:py-1 rounded-md text-xs md:text-[11px] border cursor-pointer ${
                      selectedText.outline
                        ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                        : 'bg-[#121A23] border-white/[0.08] text-[#9EB0C0]'
                    }`}
                  >{tVis('visual:inspector.outline')}</button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateText(selectedText.id, {
                        pillBackground: !selectedText.pillBackground,
                      })
                    }
                    className={`min-h-[44px] md:min-h-0 px-3 md:px-2 py-1.5 md:py-1 rounded-md text-xs md:text-[11px] border cursor-pointer ${
                      selectedText.pillBackground
                        ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                        : 'bg-[#121A23] border-white/[0.08] text-[#9EB0C0]'
                    }`}
                  >{tVis('visual:inspector.pill')}</button>
                </div>

                {/* Color swatches */}
                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-[#7E90A0]">{tVis('visual:inspector.textColor')}</span>
                  <div className="flex flex-wrap items-center gap-1 md:gap-1.5">
                    {colorSwatches.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={tVis('visual:auto.textColor', { v1: hex })}
                        onClick={() => onUpdateText(selectedText.id, { color: hex })}
                        className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 cursor-pointer"
                      >
                        <span
                          className={`w-7 h-7 md:w-6 md:h-6 rounded-md border block ${
                            selectedText.color.toLowerCase() === hex.toLowerCase()
                              ? 'border-white ring-2 ring-[#38bdf8]'
                              : 'border-white/20'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                {selectedText.pillBackground && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono uppercase text-[#7E90A0]">{tVis('visual:inspector.pillBackground')}</span>
                    <div className="flex flex-wrap items-center gap-1 md:gap-1.5">
                      {colorSwatches.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={tVis('visual:auto.pillBackgroundColor', { v1: hex })}
                          onClick={() => onUpdateText(selectedText.id, { pillColor: hex })}
                          className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 cursor-pointer"
                        >
                          <span
                            className={`w-6 h-6 md:w-5 md:h-5 rounded-md border block ${
                              selectedText.pillColor.toLowerCase() === hex.toLowerCase()
                                ? 'border-white ring-2 ring-[#38bdf8]'
                                : 'border-white/20'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-0.5">
                    <div className="flex justify-between text-[10px] font-mono text-[#8A9AA8]">
                      <span>{tVis('visual:inspector.size')}</span>
                      <span>{selectedText.fontSize}</span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={150}
                      step={2}
                      value={selectedText.fontSize}
                      onChange={(e) =>
                        onUpdateText(selectedText.id, { fontSize: Number(e.target.value) })
                      }
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <div className="flex justify-between text-[10px] font-mono text-[#8A9AA8]">
                      <span>{tVis('visual:inspector.track')}</span>
                      <span>{selectedText.letterSpacing}</span>
                    </div>
                    <input
                      type="range"
                      min={-4}
                      max={16}
                      step={1}
                      value={selectedText.letterSpacing}
                      onChange={(e) =>
                        onUpdateText(selectedText.id, {
                          letterSpacing: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <div className="flex justify-between text-[10px] font-mono text-[#8A9AA8]">
                      <span>{tVis('visual:inspector.lead')}</span>
                      <span>{selectedText.lineHeight.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.95}
                      max={1.8}
                      step={0.05}
                      value={selectedText.lineHeight}
                      onChange={(e) =>
                        onUpdateText(selectedText.id, { lineHeight: Number(e.target.value) })
                      }
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
