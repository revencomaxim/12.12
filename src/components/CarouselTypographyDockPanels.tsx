import React, { useEffect } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BookmarkPlus,
  Check,
  Copy,
  Italic,
  Layers,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import {
  CAROUSEL_COLOR_PALETTES,
  CAROUSEL_FONT_COMBINATIONS,
  CAROUSEL_FONT_OPTIONS,
  CAROUSEL_FRAME_STYLE_OPTIONS,
  CAROUSEL_TEXT_EFFECT_OPTIONS,
  CAROUSEL_VISUAL_TEMPLATES,
  CarouselColorPalette,
  CarouselFontCombination,
  CarouselFontCombinationCategory,
  CarouselFrameStyle,
  CarouselSlideDesign,
  CarouselStyleReference,
  CarouselTextBackdrop,
  CarouselTextLayer,
  CarouselVisualTemplate,
  StyleDnaBrandPalettePreset,
  applyTextEffectPresetToLayer,
  computeRelativeLuminance,
  hexToRgb,
  resolveSmartTextEffectColor,
} from '../utils/carouselPhotoUtils';
import {
  CarouselFavoriteKind,
  CarouselFavorites,
  isCarouselFavorite,
  sortWithFavoritesFirst,
} from '../utils/carouselFavoritesUtils';
import { ObsidianSelect, type ObsidianSelectOption } from './ObsidianSelect';
import { ensureDesignStudioFontsLoaded } from '../utils/onDemandFonts';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { buildUnicodeSafeFontStack } from '../utils/visualI18nUtils.ts';

const FONT_CATEGORY_GROUPS: Array<{
  category: 'display' | 'sans' | 'serif' | 'script' | 'mono';
  label: string;
}> = [
  { category: 'display', label: 'Display & Hook Fonts' },
  { category: 'sans', label: 'Modern Clean Sans' },
  { category: 'serif', label: 'Editorial & Luxury Serifs' },
  { category: 'script', label: 'Handwritten & Script' },
  { category: 'mono', label: 'Technical & Field Mono' },
];

export interface CarouselTypographyDockPanelsProps {
  activeGroup: 'text' | 'fonts' | 'colors' | 'styles';
  activeDesign: CarouselSlideDesign;
  activeLayer: CarouselTextLayer | undefined;
  deckSlideCount: number;
  deckTitle: string;
  favorites: CarouselFavorites;
  favoriteFontOptions: Array<(typeof CAROUSEL_FONT_OPTIONS)[number]>;
  brandPalette: {
    profileName: string;
    presets: StyleDnaBrandPalettePreset[];
  };
  allReferences: CarouselStyleReference[];
  comboCategoryFilter: 'all' | CarouselFontCombinationCategory;
  onChangeComboCategoryFilter: (cat: 'all' | CarouselFontCombinationCategory) => void;
  paletteToneFilter: 'all' | 'favorites' | 'dark' | 'light';
  onChangePaletteToneFilter: (tone: 'all' | 'favorites' | 'dark' | 'light') => void;
  paletteApplyAllSlides: boolean;
  onTogglePaletteApplyAllSlides: () => void;
  stylePresetFavoritesOnly: boolean;
  onChangeStylePresetFavoritesOnly: (val: boolean) => void;
  showSaveBrandKitRow: boolean;
  onToggleSaveBrandKitRow: () => void;
  brandKitNameInput: string;
  onChangeBrandKitNameInput: (val: string) => void;
  onSaveBrandKit: (e: React.FormEvent) => void;
  textEditorRef: React.RefObject<HTMLTextAreaElement | null>;
  onSelectLayerId: (id: string) => void;
  onAddTextLayer: () => void;
  onDuplicateActiveLayer: () => void;
  onDeleteActiveLayer: () => void;
  onUpdateActiveLayer: (patch: Partial<CarouselTextLayer>) => void;
  onUpdateActiveDesign: (updater: (prev: CarouselSlideDesign) => CarouselSlideDesign) => void;
  onToggleAccentWrap: () => void;
  onToggleFavorite: (kind: CarouselFavoriteKind, id: string) => void;
  onApplyBrandPalette: (preset: StyleDnaBrandPalettePreset, scope: 'current' | 'all', includeFonts: boolean) => void;
  onApplyColorPalette: (pal: CarouselColorPalette) => void;
  onInvertSlideContrast: () => void;
  onApplyVisualTemplate: (tpl: CarouselVisualTemplate, scope: 'current' | 'all') => void;
  onApplyFontCombination: (combo: CarouselFontCombination, scope: 'current' | 'all', includeColors: boolean) => void;
  onApplyVaultPreset: (ref: CarouselStyleReference, mode: 'font' | 'visual' | 'both', scope: 'current' | 'all') => void;
  onApplyStyleToAllSlides: () => void;
  onApplyVisualKit?: () => void;
  onOpenVaultModal: () => void;
  onResyncSlideCopyFromPlanner: () => void;
}

export const CarouselTypographyDockPanels: React.FC<CarouselTypographyDockPanelsProps> = ({
  activeGroup,
  activeDesign,
  activeLayer,
  deckSlideCount,
  favorites,
  favoriteFontOptions,
  brandPalette,
  allReferences,
  comboCategoryFilter,
  onChangeComboCategoryFilter,
  paletteToneFilter,
  onChangePaletteToneFilter,
  paletteApplyAllSlides,
  onTogglePaletteApplyAllSlides,
  stylePresetFavoritesOnly,
  onChangeStylePresetFavoritesOnly,
  showSaveBrandKitRow,
  onToggleSaveBrandKitRow,
  brandKitNameInput,
  onChangeBrandKitNameInput,
  onSaveBrandKit,
  textEditorRef,
  onSelectLayerId,
  onAddTextLayer,
  onDuplicateActiveLayer,
  onDeleteActiveLayer,
  onUpdateActiveLayer,
  onUpdateActiveDesign,
  onToggleAccentWrap,
  onToggleFavorite,
  onApplyBrandPalette,
  onApplyColorPalette,
  onInvertSlideContrast,
  onApplyVisualTemplate,
  onApplyFontCombination,
  onApplyVaultPreset,
  onApplyStyleToAllSlides,
  onApplyVisualKit,
  onOpenVaultModal,
  onResyncSlideCopyFromPlanner,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  useEffect(() => {
    ensureDesignStudioFontsLoaded();
  }, []);

  const renderLayerSelectorRow = () => (
    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#16232B]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">{tVis('visual:carouselTypography.layer')}</span>
        {activeDesign.textLayers.map((layer, idx) => {
          const isActive = activeLayer?.id === layer.id;
          return (
            <button
              key={layer.id}
              type="button"
              onClick={() => onSelectLayerId(layer.id)}
              className={`px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer capitalize ${
                isActive
                  ? 'bg-[#13222B] text-[#F1F5F6] border-[#2BB3C0] font-semibold'
                  : 'bg-[#080D11] text-[#8CA0AB] border-[#1E2E37] hover:text-[#F1F5F6]'
              }`}
            >
              {layer.role === 'custom' ? tVis('visual:auto.text', { v1: idx + 1 }) : layer.role}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onAddTextLayer}
          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#E2EBEE] bg-[#121D24] hover:bg-[#192832] border border-[#24353F] rounded cursor-pointer"
        >
          <Plus className="w-3 h-3 text-[#2BB3C0]" />{tVis('visual:carouselTypography.addText')}</button>
        <button
          type="button"
          disabled={!activeLayer || activeDesign.textLayers.length >= 8}
          onClick={onDuplicateActiveLayer}
          aria-label={tVis('visual:carouselTypography.duplicateActiveTextLayer')}
          className="p-1 text-[#8CA0AB] hover:text-[#F1F5F6] bg-[#090F13] border border-[#1E2E37] rounded disabled:opacity-30 cursor-pointer"
          title={tVis('visual:carouselTypography.duplicateLayer')}
        >
          <Copy className="w-3 h-3" />
        </button>
        <button
          type="button"
          disabled={!activeLayer || activeDesign.textLayers.length <= 1}
          onClick={onDeleteActiveLayer}
          aria-label={tVis('visual:carouselTypography.deleteActiveTextLayer')}
          className="p-1 text-[#8CA0AB] hover:text-[#F87171] bg-[#090F13] border border-[#1E2E37] rounded disabled:opacity-30 cursor-pointer"
          title={tVis('visual:carouselTypography.deleteLayer')}
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );

  if (activeGroup === 'text') {
    if (!activeLayer) return null;
    return (
      <div className="space-y-3" data-testid="carousel-compartment-text">
        {renderLayerSelectorRow()}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Copy Editor */}
          <div className="lg:col-span-5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="slide-layer-text" className="text-[11px] font-semibold text-[#A2B3BC]">{tVis('visual:carouselTypography.overlayCopy')}</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleAccentWrap}
                  className="text-[11px] font-mono text-[#38bdf8] hover:text-[#38bdf8] cursor-pointer"
                  title={tVis('visual:carouselTypography.wrapSelectedWordsInAsterisks')}
                >{tVis('visual:carouselTypography.wrapAccent')}</button>
                <button
                  type="button"
                  data-testid="sync-slide-copy-btn"
                  onClick={onResyncSlideCopyFromPlanner}
                  className="text-[11px] text-[#2BB3C0] hover:text-[#66DCE8] cursor-pointer"
                >{tVis('visual:carouselTypography.syncPlanner')}</button>
              </div>
            </div>
            <textarea
              ref={textEditorRef}
              id="slide-layer-text"
              rows={2}
              value={activeLayer.text}
              onChange={(e) => onUpdateActiveLayer({ text: e.target.value })}
              placeholder={tVis('visual:carouselTypography.typeOverlayTextUseWord')}
              className="w-full px-2.5 py-1.5 text-xs text-[#F1F5F6] bg-[#080D11] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0] leading-snug"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded border border-[#24353F] bg-[#080D11] p-0.5">
                {(
                  [
                    { id: 'left', icon: AlignLeft, label: 'Align left' },
                    { id: 'center', icon: AlignCenter, label: 'Align center' },
                    { id: 'right', icon: AlignRight, label: 'Align right' },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-label={opt.label}
                      onClick={() => onUpdateActiveLayer({ align: opt.id })}
                      className={`p-1.5 rounded cursor-pointer ${
                        activeLayer.align === opt.id
                          ? 'bg-[#17242C] text-[#F1F5F6]'
                          : 'text-[#7D939E] hover:text-[#D7E2E7]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex rounded border border-[#24353F] bg-[#080D11] p-0.5">
                {(
                  [
                    { id: 'none', label: 'Aa' },
                    { id: 'uppercase', label: 'AA' },
                    { id: 'lowercase', label: 'aa' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onUpdateActiveLayer({ textTransform: c.id })}
                    className={`px-2 py-1 text-[11px] font-mono rounded cursor-pointer ${
                      activeLayer.textTransform === c.id
                        ? 'bg-[#17242C] text-[#F1F5F6] font-semibold'
                        : 'text-[#7D939E] hover:text-[#D7E2E7]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-label={tVis('visual:carouselTypography.toggleItalic')}
                aria-pressed={activeLayer.italic}
                onClick={() => onUpdateActiveLayer({ italic: !activeLayer.italic })}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border cursor-pointer ${
                  activeLayer.italic
                    ? 'bg-[#17242C] text-[#F1F5F6] border-[#2BB3C0]'
                    : 'bg-[#080D11] text-[#8CA0AB] border-[#24353F]'
                }`}
              >
                <Italic className="w-3 h-3" />{tVis('visual:carouselTypography.italic')}</button>
            </div>
          </div>

          {/* Sliders & Backdrop */}
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2.5">
            <div>
              <div className="flex justify-between text-[11px] text-[#8CA0AB] mb-0.5">
                <span>{tVis('visual:carouselTypography.size')}</span>
                <span className="font-mono tabular-nums text-[#D7E2E7]">{activeLayer.fontSize}{tVis('visual:carouselTypography.px')}</span>
              </div>
              <input
                type="range"
                aria-label={tVis('visual:carouselTypography.fontSize')}
                min={20}
                max={136}
                step={2}
                value={activeLayer.fontSize}
                onChange={(e) => onUpdateActiveLayer({ fontSize: Number(e.target.value) })}
                className="w-full accent-[#38bdf8]"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-[#8CA0AB] mb-0.5">
                <span>{tVis('visual:carouselTypography.weight')}</span>
                <span className="font-mono tabular-nums text-[#D7E2E7]">{activeLayer.fontWeight}</span>
              </div>
              <input
                type="range"
                aria-label={tVis('visual:carouselTypography.fontWeight')}
                min={400}
                max={800}
                step={100}
                value={activeLayer.fontWeight}
                onChange={(e) => onUpdateActiveLayer({ fontWeight: Number(e.target.value) })}
                className="w-full accent-[#38bdf8]"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-[#8CA0AB] mb-0.5">
                <span>{tVis('visual:carouselTypography.lineHeight')}</span>
                <span className="font-mono tabular-nums text-[#D7E2E7]">
                  {activeLayer.lineHeight.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                aria-label={tVis('visual:carouselTypography.lineHeight2')}
                min={0.95}
                max={1.75}
                step={0.05}
                value={activeLayer.lineHeight}
                onChange={(e) => onUpdateActiveLayer({ lineHeight: Number(e.target.value) })}
                className="w-full accent-[#2BB3C0]"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-[#8CA0AB] mb-0.5">
                <span>{tVis('visual:carouselTypography.tracking')}</span>
                <span className="font-mono tabular-nums text-[#D7E2E7]">
                  {activeLayer.letterSpacing.toFixed(2)}{tVis('visual:carouselTypography.em')}</span>
              </div>
              <input
                type="range"
                aria-label={tVis('visual:carouselTypography.letterSpacing')}
                min={-0.05}
                max={0.22}
                step={0.01}
                value={activeLayer.letterSpacing}
                onChange={(e) => onUpdateActiveLayer({ letterSpacing: Number(e.target.value) })}
                className="w-full accent-[#2BB3C0]"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-[#8CA0AB] mb-0.5">
                <span>{tVis('visual:carouselTypography.dropShadow')}</span>
                <span className="font-mono tabular-nums text-[#D7E2E7]">
                  {Math.round(activeLayer.shadowStrength * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label={tVis('visual:carouselTypography.dropShadowStrength')}
                min={0}
                max={1}
                step={0.05}
                value={activeLayer.shadowStrength}
                onChange={(e) => onUpdateActiveLayer({ shadowStrength: Number(e.target.value) })}
                className="w-full accent-[#38bdf8]"
              />
            </div>
            <div>
              <span className="block text-[11px] text-[#8CA0AB] mb-1">{tVis('visual:carouselTypography.textBackdrop')}</span>
              <div className="inline-flex w-full rounded border border-[#24353F] bg-[#080D11] p-0.5">
                {(['none', 'frost', 'solid'] as CarouselTextBackdrop[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdateActiveLayer({ backdrop: mode })}
                    className={`flex-1 py-0.5 text-[10px] capitalize rounded cursor-pointer ${
                      activeLayer.backdrop === mode
                        ? 'bg-[#17242C] text-[#F1F5F6] font-semibold'
                        : 'text-[#7D939E] hover:text-[#D7E2E7]'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeGroup === 'fonts') {
    const displayedFontCombos = sortWithFavoritesFirst(
      CAROUSEL_FONT_COMBINATIONS.filter((c) => {
        if (stylePresetFavoritesOnly && !isCarouselFavorite(favorites, 'stylePresets', c.id)) {
          return false;
        }
        return comboCategoryFilter === 'all' || c.category === comboCategoryFilter;
      }),
      (c) => c.id,
      favorites.stylePresets
    );

    return (
      <div className="space-y-3" data-testid="carousel-compartment-fonts">
        {renderLayerSelectorRow()}

        {activeLayer && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <div className="flex items-center justify-between gap-1 mb-1">
                <label htmlFor="layer-main-font" className="text-[11px] font-semibold text-[#8CA0AB]">{tVis('visual:carouselTypography.mainFont')}{CAROUSEL_FONT_OPTIONS.length})
                </label>
                {(() => {
                  const isFav = isCarouselFavorite(favorites, 'fonts', activeLayer.fontFamily);
                  return (
                    <button
                      type="button"
                      data-testid="toggle-favorite-main-font"
                      aria-pressed={isFav}
                      onClick={() => onToggleFavorite('fonts', activeLayer.fontFamily)}
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] rounded border cursor-pointer ${
                        isFav
                          ? 'bg-[#2A1B0E] text-[#7dd3fc] border-[#38bdf8]/70 font-semibold'
                          : 'bg-[#080D11] text-[#7D939E] border-[#1E2E37] hover:text-[#7dd3fc]'
                      }`}
                    >
                      <Star className="w-2.5 h-2.5" fill={isFav ? 'currentColor' : 'none'} />
                      <span>{isFav ? tVis('visual:auto.saved') : tVis('visual:auto.fav')}</span>
                    </button>
                  );
                })()}
              </div>
              <ObsidianSelect
                id="layer-main-font"
                size="sm"
                data-testid="layer-main-font-select"
                ariaLabel={tVis('visual:ariaLabels.mainFont')}
                value={activeLayer.fontFamily}
                onChange={(val) => onUpdateActiveLayer({ fontFamily: val })}
                options={[
                  ...(favoriteFontOptions.length > 0
                    ? favoriteFontOptions.map<ObsidianSelectOption>((f) => ({
                        value: f.family,
                        label: `★ ${f.label}`,
                        group: '★ Favorite Fonts',
                      }))
                    : []),
                  ...FONT_CATEGORY_GROUPS.flatMap((grp) =>
                    CAROUSEL_FONT_OPTIONS.filter((f) => f.category === grp.category).map<ObsidianSelectOption>(
                      (f) => ({
                        value: f.family,
                        label: f.label,
                        group: grp.label,
                      })
                    )
                  ),
                ]}
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-1 mb-1">
                <label htmlFor="layer-accent-font" className="text-[11px] font-semibold text-[#8CA0AB]">{tVis('visual:carouselTypography.accentFont')}</label>
                {(() => {
                  const isFav = isCarouselFavorite(favorites, 'fonts', activeLayer.accentFontFamily);
                  return (
                    <button
                      type="button"
                      data-testid="toggle-favorite-accent-font"
                      aria-pressed={isFav}
                      onClick={() => onToggleFavorite('fonts', activeLayer.accentFontFamily)}
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] rounded border cursor-pointer ${
                        isFav
                          ? 'bg-[#2A1B0E] text-[#7dd3fc] border-[#38bdf8]/70 font-semibold'
                          : 'bg-[#080D11] text-[#7D939E] border-[#1E2E37] hover:text-[#7dd3fc]'
                      }`}
                    >
                      <Star className="w-2.5 h-2.5" fill={isFav ? 'currentColor' : 'none'} />
                      <span>{isFav ? tVis('visual:auto.saved') : tVis('visual:auto.fav')}</span>
                    </button>
                  );
                })()}
              </div>
              <ObsidianSelect
                id="layer-accent-font"
                size="sm"
                data-testid="layer-accent-font-select"
                ariaLabel={tVis('visual:ariaLabels.accentFont')}
                value={activeLayer.accentFontFamily}
                onChange={(val) => onUpdateActiveLayer({ accentFontFamily: val })}
                options={[
                  ...(favoriteFontOptions.length > 0
                    ? favoriteFontOptions.map<ObsidianSelectOption>((f) => ({
                        value: f.family,
                        label: `★ ${f.label}`,
                        group: '★ Favorite Fonts',
                      }))
                    : []),
                  ...FONT_CATEGORY_GROUPS.flatMap((grp) =>
                    CAROUSEL_FONT_OPTIONS.filter((f) => f.category === grp.category).map<ObsidianSelectOption>(
                      (f) => ({
                        value: f.family,
                        label: f.label,
                        group: grp.label,
                      })
                    )
                  ),
                ]}
              />
            </div>
          </div>
        )}

        {activeLayer && favoriteFontOptions.length > 0 && (
          <div data-testid="favorite-fonts-strip" className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase text-[#7dd3fc]">
              <Star className="w-2.5 h-2.5" fill="currentColor" />{tVis('visual:carouselTypography.favFonts')}</span>
            {favoriteFontOptions.map((f) => (
              <button
                key={`chip-${f.id}`}
                type="button"
                data-testid={`favorite-font-chip-${f.family}`}
                onClick={() => onUpdateActiveLayer({ fontFamily: f.family })}
                style={{ fontFamily: buildUnicodeSafeFontStack(f.family) }}
                className={`px-2 py-0.5 text-[11px] rounded border cursor-pointer ${
                  activeLayer.fontFamily === f.family
                    ? 'bg-[#2A1B0E] text-[#7dd3fc] border-[#38bdf8] font-semibold'
                    : 'bg-[#080D11] text-[#C6D4DB] border-[#24353F] hover:border-[#38bdf8]/70'
                }`}
              >
                {f.family}
              </button>
            ))}
          </div>
        )}

        {/* Top 20 Curated Font Pairings */}
        <div data-testid="social-font-combos-section" className="space-y-2 pt-2 border-t border-[#16232B]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#F1F5F6]">{tVis('visual:carouselTypography.top20SocialFontPairings')}</span>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All (20)' },
                  { id: 'editorial', label: 'Editorial' },
                  { id: 'bold', label: 'Bold' },
                  { id: 'modern', label: 'Modern' },
                  { id: 'warm', label: 'Warm' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  data-testid={`combo-filter-${cat.id}`}
                  onClick={() => {
                    onChangeStylePresetFavoritesOnly(false);
                    onChangeComboCategoryFilter(cat.id);
                  }}
                  className={`px-2 py-0.5 text-[10px] font-medium rounded border cursor-pointer ${
                    !stylePresetFavoritesOnly && comboCategoryFilter === cat.id
                      ? 'bg-[#13222B] text-[#7DE3ED] border-[#2BB3C0] font-semibold'
                      : 'bg-[#080D11] text-[#8CA0AB] border-[#1E2E37] hover:text-[#F1F5F6]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {displayedFontCombos.map((combo) => {
              const pal =
                CAROUSEL_COLOR_PALETTES.find((p) => p.id === combo.paletteId) ??
                CAROUSEL_COLOR_PALETTES[0];
              const isApplied = activeDesign.appliedPresetId === combo.id;
              const isFav = isCarouselFavorite(favorites, 'stylePresets', combo.id);
              return (
                <div
                  key={combo.id}
                  data-testid={`font-combo-card-${combo.id}`}
                  className={`p-2 rounded border transition-colors ${
                    isApplied
                      ? 'bg-[#122028] border-[#38bdf8]'
                      : isFav
                        ? 'bg-[#0B1217] border-[#38bdf8]/45'
                        : 'bg-[#080D11] border-[#1E2E37] hover:border-[#2C424E]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div
                        className="text-xs font-semibold text-[#F1F5F6] truncate flex items-center gap-1"
                        style={{ fontFamily: buildUnicodeSafeFontStack(combo.headlineFont) }}
                      >
                        {combo.name}
                        {isApplied && <Check className="w-3 h-3 text-[#38bdf8] shrink-0" />}
                      </div>
                      <div className="text-[10px] text-[#7D939E] truncate">
                        {combo.headlineFont} + {combo.accentFont}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/25"
                        style={{ backgroundColor: pal.primaryText }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/25"
                        style={{ backgroundColor: pal.secondaryText }}
                      />
                      <button
                        type="button"
                        data-testid={`favorite-style-preset-${combo.id}`}
                        aria-pressed={isFav}
                        onClick={() => onToggleFavorite('stylePresets', combo.id)}
                        className={`p-0.5 cursor-pointer ${
                          isFav ? 'text-[#38bdf8]' : 'text-[#556A75] hover:text-[#7dd3fc]'
                        }`}
                      >
                        <Star className="w-3 h-3" fill={isFav ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1">
                    <button
                      type="button"
                      data-testid={`apply-combo-slide-${combo.id}`}
                      onClick={() => onApplyFontCombination(combo, 'current', true)}
                      className="flex-1 py-0.5 text-[10px] font-medium text-[#E2EBEE] bg-[#121D24] hover:bg-[#1A2A34] border border-[#24353F] rounded cursor-pointer"
                    >{tVis('visual:carouselTypography.slide')}</button>
                    <button
                      type="button"
                      data-testid={`apply-combo-all-${combo.id}`}
                      onClick={() => onApplyFontCombination(combo, 'all', true)}
                      className="flex-1 py-0.5 text-[10px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer"
                    >{tVis('visual:carouselTypography.all')}</button>
                    <button
                      type="button"
                      onClick={() => onApplyFontCombination(combo, 'current', false)}
                      className="px-1.5 py-0.5 text-[10px] text-[#8CA0AB] hover:text-[#F1F5F6] border border-[#1E2E37] rounded cursor-pointer"
                    >{tVis('visual:carouselTypography.fonts')}</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (activeGroup === 'colors') {
    const filteredPalettes = sortWithFavoritesFirst(
      CAROUSEL_COLOR_PALETTES.filter((pal) => {
        if (paletteToneFilter === 'all') return true;
        if (paletteToneFilter === 'favorites') {
          return isCarouselFavorite(favorites, 'colorCombos', pal.id);
        }
        const rgb = hexToRgb(pal.primaryText);
        const lum = computeRelativeLuminance(rgb.r, rgb.g, rgb.b);
        return paletteToneFilter === 'light' ? lum >= 0.45 : lum < 0.45;
      }),
      (pal) => pal.id,
      favorites.colorCombos
    );

    return (
      <div className="space-y-3" data-testid="carousel-compartment-colors">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left: Custom Pickers + Brand Palette + Text Effects */}
          <div className="lg:col-span-5 space-y-2.5">
            {activeLayer && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded bg-[#080D11] border border-[#1A2830]">
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-1 text-[11px] text-[#8CA0AB] cursor-pointer">{tVis('visual:carouselTypography.text')}<input
                      type="color"
                      data-testid="primary-text-color-picker"
                      aria-label={tVis('visual:carouselTypography.primaryTextColor')}
                      value={activeLayer.color}
                      onChange={(e) => onUpdateActiveLayer({ color: e.target.value })}
                      className="w-5 h-5 rounded border border-[#24353F] bg-transparent cursor-pointer"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-[#8CA0AB] cursor-pointer">{tVis('visual:carouselTypography.accent')}<input
                      type="color"
                      data-testid="accent-text-color-picker"
                      aria-label={tVis('visual:carouselTypography.accentTextColor')}
                      value={activeLayer.accentColor}
                      onChange={(e) => onUpdateActiveLayer({ accentColor: e.target.value })}
                      className="w-5 h-5 rounded border border-[#24353F] bg-transparent cursor-pointer"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-[#8CA0AB] cursor-pointer">{tVis('visual:carouselTypography.plate')}<input
                      type="color"
                      data-testid="backdrop-color-picker"
                      aria-label={tVis('visual:carouselTypography.backdropColor')}
                      value={activeLayer.backdropColor}
                      onChange={(e) => onUpdateActiveLayer({ backdropColor: e.target.value })}
                      className="w-5 h-5 rounded border border-[#24353F] bg-transparent cursor-pointer"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  data-testid="invert-slide-contrast-btn"
                  onClick={onInvertSlideContrast}
                  className="px-2 py-1 text-[10px] font-medium text-[#38bdf8] bg-[#141A1E] hover:bg-[#1C262C] border border-[#24353F] rounded cursor-pointer"
                >{tVis('visual:carouselTypography.invertContrast')}</button>
              </div>
            )}

            {/* Style DNA Brand Palette */}
            <div data-testid="brand-palette-section" className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#38bdf8]">{tVis('visual:carouselTypography.styleDna')}{brandPalette.profileName}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {brandPalette.presets.map((preset) => (
                  <div
                    key={preset.id}
                    className={`p-1.5 rounded border bg-[#080D11] space-y-1 ${
                      activeDesign.appliedPresetId === preset.id
                        ? 'border-[#38bdf8]'
                        : 'border-[#1E2E37]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-semibold text-[#E2EBEE] truncate">
                        {preset.label.replace('Brand ', '')}
                      </span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: preset.primaryText }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: preset.secondaryText }}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid={`brand-palette-apply-${preset.id}`}
                        onClick={() => onApplyBrandPalette(preset, 'current', true)}
                        className="flex-1 py-0.5 text-[10px] text-[#D7E2E7] bg-[#121D24] border border-[#24353F] rounded cursor-pointer"
                      >{tVis('visual:carouselTypography.slide')}</button>
                      <button
                        type="button"
                        onClick={() => onApplyBrandPalette(preset, 'all', true)}
                        className="flex-1 py-0.5 text-[10px] font-semibold text-[#070B0E] bg-[#38bdf8] rounded cursor-pointer"
                      >{tVis('visual:carouselTypography.all')}</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Text Effects */}
            {activeLayer && (
              <div className="space-y-1.5 pt-1.5 border-t border-[#16232B]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#8CA0AB]">{tVis('visual:carouselTypography.textEffect')}</span>
                  <label className="inline-flex items-center gap-1 text-[10px] text-[#8CA0AB] cursor-pointer">{tVis('visual:carouselTypography.tint')}<input
                      type="color"
                      data-testid="text-effect-color-picker"
                      aria-label={tVis('visual:carouselTypography.textEffectColor')}
                      value={resolveSmartTextEffectColor(
                        activeLayer,
                        activeLayer.textEffect || 'none',
                        activeDesign.scrim.color || activeDesign.backgroundColor || '#070B0E',
                        false
                      )}
                      onChange={(e) => onUpdateActiveLayer({ effectColor: e.target.value })}
                      className="w-4 h-4 rounded border border-[#24353F] bg-transparent cursor-pointer"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {CAROUSEL_TEXT_EFFECT_OPTIONS.map((eff) => {
                    const active = (activeLayer.textEffect || 'none') === eff.id;
                    const surfaceHex =
                      activeDesign.scrim.color || activeDesign.backgroundColor || '#070B0E';
                    return (
                      <button
                        key={eff.id}
                        type="button"
                        data-testid={`text-effect-btn-${eff.id}`}
                        onClick={() =>
                          onUpdateActiveLayer(
                            applyTextEffectPresetToLayer(activeLayer, eff.id, surfaceHex)
                          )
                        }
                        className={`py-1 px-1 text-[10px] font-medium rounded border cursor-pointer truncate ${
                          active
                            ? 'bg-[#13222B] text-[#7DE3ED] border-[#2BB3C0] font-semibold'
                            : 'bg-[#080D11] text-[#8CA0AB] border-[#1E2E37] hover:text-[#F1F5F6]'
                        }`}
                      >
                        {eff.label.replace(' Stroke', '').replace(' Pill', '')}
                      </button>
                    );
                  })}
                </div>
                {(activeLayer.textEffect || 'none') !== 'none' && (
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-[#8CA0AB] whitespace-nowrap">{tVis('visual:carouselTypography.strength')}</span>
                    <input
                      type="range"
                      data-testid="text-effect-strength-slider"
                      aria-label={tVis('visual:carouselTypography.textEffectStrength')}
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={activeLayer.effectStrength ?? 0.78}
                      onChange={(e) =>
                        onUpdateActiveLayer({ effectStrength: Number(e.target.value) })
                      }
                      className="flex-1 accent-[#2BB3C0]"
                    />
                    <span className="font-mono text-[10px] text-[#D7E2E7] tabular-nums">
                      {Math.round((activeLayer.effectStrength ?? 0.78) * 100)}%
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: 24 Social Media Text Color Combinations */}
          <div className="lg:col-span-7 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-[#F1F5F6]">{tVis('visual:carouselTypography.colorCombinations')}{CAROUSEL_COLOR_PALETTES.length})
                </span>
                <button
                  type="button"
                  data-testid="palette-scope-toggle"
                  onClick={onTogglePaletteApplyAllSlides}
                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded border cursor-pointer whitespace-nowrap ${
                    paletteApplyAllSlides
                      ? 'bg-[#2A1B0E] text-[#7dd3fc] border-[#38bdf8]/70 font-semibold'
                      : 'bg-[#080D11] text-[#7D939E] border-[#1E2E37] hover:text-[#D7E2E7]'
                  }`}
                >
                  {paletteApplyAllSlides ? tVis('visual:auto.scopeAllSlides') : tVis('visual:auto.scopeSlide')}
                </button>
              </div>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'favorites', label: `★ (${favorites.colorCombos.length})` },
                    { id: 'light', label: 'Light' },
                    { id: 'dark', label: 'Dark' },
                  ] as const
                ).map((tone) => (
                  <button
                    key={tone.id}
                    type="button"
                    data-testid={`palette-tone-filter-${tone.id}`}
                    onClick={() => onChangePaletteToneFilter(tone.id)}
                    className={`px-2 py-0.5 text-[10px] font-medium rounded border cursor-pointer ${
                      paletteToneFilter === tone.id
                        ? tone.id === 'favorites'
                          ? 'bg-[#2A1B0E] text-[#7dd3fc] border-[#38bdf8] font-semibold'
                          : 'bg-[#13222B] text-[#7DE3ED] border-[#2BB3C0] font-semibold'
                        : 'bg-[#080D11] text-[#8CA0AB] border-[#1E2E37] hover:text-[#F1F5F6]'
                    }`}
                  >
                    {tone.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredPalettes.length === 0 ? (
              <div
                data-testid="palette-favorites-empty"
                className="px-3 py-4 text-center text-[11px] text-[#7D939E] bg-[#080D11] border border-dashed border-[#1E2E37] rounded"
              >{tVis('visual:carouselTypography.noFavoriteTextColorCombos')}</div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {filteredPalettes.map((pal) => {
                  const isFav = isCarouselFavorite(favorites, 'colorCombos', pal.id);
                  return (
                    <div
                      key={pal.id}
                      className={`flex items-center bg-[#080D11] border rounded overflow-hidden ${
                        isFav
                          ? 'border-[#38bdf8]/55 hover:border-[#38bdf8]'
                          : 'border-[#1E2E37] hover:border-[#2BB3C0]'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`palette-swatch-${pal.id}`}
                        onClick={() => onApplyColorPalette(pal)}
                        className="flex-1 min-w-0 flex items-center gap-1.5 px-2 py-1.5 text-left text-[11px] text-[#C6D4DB] hover:bg-[#111B21] cursor-pointer"
                      >
                        <span
                          className="w-3 h-3 rounded-full shrink-0 border border-white/25"
                          style={{ backgroundColor: pal.primaryText }}
                        />
                        <span
                          className="w-3 h-3 rounded-full shrink-0 border border-white/25"
                          style={{ backgroundColor: pal.secondaryText }}
                        />
                        <span className="truncate">{pal.name}</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`favorite-color-combo-${pal.id}`}
                        aria-pressed={isFav}
                        onClick={() => onToggleFavorite('colorCombos', pal.id)}
                        className={`px-1.5 py-1.5 shrink-0 border-l border-[#1A2830] hover:bg-[#111B21] cursor-pointer ${
                          isFav ? 'text-[#38bdf8]' : 'text-[#556A75] hover:text-[#7dd3fc]'
                        }`}
                      >
                        <Star className="w-3 h-3" fill={isFav ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // activeGroup === 'styles'
  const displayedVisualTemplates = sortWithFavoritesFirst(
    stylePresetFavoritesOnly
      ? CAROUSEL_VISUAL_TEMPLATES.filter((t) =>
          isCarouselFavorite(favorites, 'stylePresets', t.id)
        )
      : CAROUSEL_VISUAL_TEMPLATES,
    (t) => t.id,
    favorites.stylePresets
  );
  const displayedStyleRefs = sortWithFavoritesFirst(
    stylePresetFavoritesOnly
      ? allReferences.filter((r) => isCarouselFavorite(favorites, 'stylePresets', r.id))
      : allReferences,
    (r) => r.id,
    favorites.stylePresets
  );

  return (
    <div className="space-y-3" data-testid="carousel-compartment-styles">
      {/* Top Row: Filter + Frame Style + Sync & Save Brand Kit */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#16232B]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="style-presets-all-filter"
            onClick={() => onChangeStylePresetFavoritesOnly(false)}
            className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
              !stylePresetFavoritesOnly
                ? 'bg-[#13222B] text-[#7DE3ED] border-[#2BB3C0] font-semibold'
                : 'bg-[#080D11] text-[#8CA0AB] border-[#1E2E37]'
            }`}
          >{tVis('visual:carouselTypography.allStyles')}</button>
          <button
            type="button"
            data-testid="style-presets-favorites-filter"
            onClick={() => onChangeStylePresetFavoritesOnly(true)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
              stylePresetFavoritesOnly
                ? 'bg-[#2A1B0E] text-[#7dd3fc] border-[#38bdf8] font-semibold'
                : 'bg-[#080D11] text-[#8CA0AB] border-[#1E2E37]'
            }`}
          >
            <Star className="w-3 h-3" fill={stylePresetFavoritesOnly ? 'currentColor' : 'none'} />{tVis('visual:carouselTypography.favs')}{favorites.stylePresets.length})
          </button>

          {/* Frame Styles inline */}
          <div className="hidden sm:flex items-center gap-1 ml-2 pl-2 border-l border-[#1A2830]">
            <span className="text-[10px] font-mono text-[#7D939E] mr-0.5">{tVis('visual:carouselTypography.frame')}</span>
            {CAROUSEL_FRAME_STYLE_OPTIONS.map((fr) => (
              <button
                key={fr.id}
                type="button"
                data-testid={`frame-style-btn-${fr.id}`}
                onClick={() =>
                  onUpdateActiveDesign((prev) => ({
                    ...prev,
                    frameStyle: fr.id as CarouselFrameStyle,
                  }))
                }
                className={`px-2 py-1 text-[10px] font-medium rounded border cursor-pointer ${
                  (activeDesign.frameStyle || 'none') === fr.id
                    ? 'bg-[#13222B] text-[#7DE3ED] border-[#2BB3C0] font-semibold'
                    : 'bg-[#080D11] text-[#8CA0AB] border-[#1E2E37]'
                }`}
              >
                {fr.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onApplyVisualKit && (
            <button
              type="button"
              data-testid="apply-visual-kit-btn"
              onClick={onApplyVisualKit}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#7dd3fc] bg-[#2A1B0E] hover:bg-[#3A2512] border border-[#38bdf8]/50 hover:border-[#38bdf8] rounded cursor-pointer"
            >
              <Check className="w-3 h-3 text-[#38bdf8]" />{tVis('visual:carouselTypography.applyVisualKit')}</button>
          )}
          <button
            type="button"
            data-testid="sync-style-all-slides-btn"
            onClick={onApplyStyleToAllSlides}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#E2EBEE] bg-[#121D24] hover:bg-[#192832] border border-[#24353F] hover:border-[#38bdf8] rounded cursor-pointer"
          >
            <Layers className="w-3 h-3 text-[#38bdf8]" />{tVis('visual:carouselTypography.syncToAll')}{deckSlideCount}
          </button>
          <button
            type="button"
            data-testid="toggle-save-brand-kit-btn"
            onClick={onToggleSaveBrandKitRow}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#7DE3ED] bg-[#10242D] hover:bg-[#16323F] border border-[#2BB3C0]/55 rounded cursor-pointer"
          >
            <BookmarkPlus className="w-3 h-3 text-[#2BB3C0]" />{tVis('visual:carouselTypography.saveKit')}</button>
          <button
            type="button"
            onClick={onOpenVaultModal}
            className="px-2.5 py-1 text-[11px] font-medium text-[#2BB3C0] bg-[#080D11] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
          >{tVis('visual:carouselTypography.styleVault')}{allReferences.length})
          </button>
        </div>
      </div>

      {showSaveBrandKitRow && (
        <form
          onSubmit={onSaveBrandKit}
          className="flex items-center gap-2 p-2 rounded bg-[#080D11] border border-[#2BB3C0]/45"
        >
          <input
            type="text"
            aria-label={tVis('visual:carouselTypography.customBrandKitName')}
            value={brandKitNameInput}
            onChange={(e) => onChangeBrandKitNameInput(e.target.value)}
            placeholder={tVis('visual:carouselTypography.brandKitName')}
            className="flex-1 min-w-0 px-2.5 py-1 text-xs text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
          />
          <button
            type="submit"
            data-testid="confirm-save-brand-kit-btn"
            className="px-2.5 py-1 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] rounded cursor-pointer"
          >{tVis('visual:carouselTypography.save')}</button>
        </form>
      )}

      {/* Visual Displacement Templates */}
      {displayedVisualTemplates.length > 0 && (
        <div data-testid="visual-templates-section" className="space-y-1.5">
          <span className="text-[11px] font-semibold text-[#A2B3BC]">{tVis('visual:carouselTypography.visualPaperAmpMidFade')}</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {displayedVisualTemplates.map((tpl) => {
              const isApplied = activeDesign.appliedPresetId === tpl.id;
              const isFav = isCarouselFavorite(favorites, 'stylePresets', tpl.id);
              return (
                <div
                  key={tpl.id}
                  data-testid={`visual-template-card-${tpl.id}`}
                  className={`p-2 rounded border ${
                    isApplied
                      ? 'bg-[#122028] border-[#38bdf8]'
                      : 'bg-[#080D11] border-[#1E2E37] hover:border-[#2C424E]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-6 h-7 rounded shrink-0 border border-white/20"
                      style={{ background: tpl.previewGradient }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-[#F1F5F6] truncate">
                        {tpl.name}
                      </div>
                      <div className="text-[10px] text-[#7D939E] truncate">{tpl.tagline}</div>
                    </div>
                    <button
                      type="button"
                      data-testid={`favorite-style-preset-${tpl.id}`}
                      onClick={() => onToggleFavorite('stylePresets', tpl.id)}
                      className={`p-0.5 cursor-pointer ${
                        isFav ? 'text-[#38bdf8]' : 'text-[#556A75]'
                      }`}
                    >
                      <Star className="w-3 h-3" fill={isFav ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1">
                    <button
                      type="button"
                      data-testid={`apply-visual-template-slide-${tpl.id}`}
                      onClick={() => onApplyVisualTemplate(tpl, 'current')}
                      className="flex-1 py-0.5 text-[10px] text-[#E2EBEE] bg-[#121D24] border border-[#24353F] rounded cursor-pointer"
                    >{tVis('visual:carouselTypography.slide')}</button>
                    <button
                      type="button"
                      data-testid={`apply-visual-template-all-${tpl.id}`}
                      onClick={() => onApplyVisualTemplate(tpl, 'all')}
                      className="flex-1 py-0.5 text-[10px] font-semibold text-[#070B0E] bg-[#38bdf8] rounded cursor-pointer"
                    >{tVis('visual:carouselTypography.all')}</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Creator Style References & Brand Kits */}
      {displayedStyleRefs.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-[#16232B]">
          <span className="text-[11px] font-semibold text-[#A2B3BC]">{tVis('visual:carouselTypography.creatorStyleReferencesAmpBrand')}</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {displayedStyleRefs.map((ref) => {
              const isApplied = activeDesign.appliedPresetId === ref.id;
              const isFav = isCarouselFavorite(favorites, 'stylePresets', ref.id);
              return (
                <div
                  key={ref.id}
                  data-testid={`style-ref-card-${ref.id}`}
                  className={`p-2 rounded border ${
                    isApplied
                      ? 'bg-[#122028] border-[#38bdf8]'
                      : 'bg-[#080D11] border-[#1E2E37] hover:border-[#2C424E]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F1F5F6] truncate flex items-center gap-1">
                        {ref.name}
                        {isApplied && <Check className="w-3 h-3 text-[#38bdf8]" />}
                      </div>
                      <div className="text-[10px] font-mono text-[#7D939E] truncate">
                        {ref.headlineFont} + {ref.accentFont}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/25"
                        style={{ backgroundColor: ref.primaryColor }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/25"
                        style={{ backgroundColor: ref.accentColor }}
                      />
                      <button
                        type="button"
                        data-testid={`favorite-style-preset-${ref.id}`}
                        onClick={() => onToggleFavorite('stylePresets', ref.id)}
                        className={`p-0.5 cursor-pointer ${
                          isFav ? 'text-[#38bdf8]' : 'text-[#556A75]'
                        }`}
                      >
                        <Star className="w-3 h-3" fill={isFav ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onApplyVaultPreset(ref, 'both', 'current')}
                      className="flex-1 py-0.5 text-[10px] text-[#E2EBEE] bg-[#121D24] border border-[#24353F] rounded cursor-pointer"
                    >{tVis('visual:carouselTypography.slide')}</button>
                    <button
                      type="button"
                      onClick={() => onApplyVaultPreset(ref, 'both', 'all')}
                      className="flex-1 py-0.5 text-[10px] font-semibold text-[#070B0E] bg-[#38bdf8] rounded cursor-pointer"
                    >{tVis('visual:carouselTypography.allSlides')}</button>
                    <button
                      type="button"
                      onClick={() => onApplyVaultPreset(ref, 'font', 'all')}
                      className="px-1.5 py-0.5 text-[10px] text-[#8CA0AB] border border-[#1E2E37] rounded cursor-pointer"
                    >{tVis('visual:carouselTypography.fonts')}</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
