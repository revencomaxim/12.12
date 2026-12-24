import { translateFromActiveLanguage } from '../../i18n/activeUiLanguageStore.ts';
import type {
  ColorGradeSettings,
  CuratedFontId,
  GraphicOverlayKind,
  GraphicOverlayLayer,
  TastePackId,
  TextLayer,
  VisualKitSummary,
  VisualSlide,
} from './types.ts';

export interface CuratedFontOption {
  id: CuratedFontId;
  label: string;
  category: 'Display' | 'Editorial' | 'Mono' | 'Clean Sans' | 'Hand';
  cssFamily: string;
  defaultWeight: number;
  previewSample: string;
}

export const CURATED_FONTS: CuratedFontOption[] = [
  {
    id: 'oswald',
    label: 'Oswald',
    category: 'Display',
    cssFamily: '"Oswald", "Barlow Condensed", sans-serif',
    defaultWeight: 700,
    previewSample: 'FRAME THE SIGNAL',
  },
  {
    id: 'bebas',
    label: 'Bebas Neue',
    category: 'Display',
    cssFamily: '"Bebas Neue", "Oswald", sans-serif',
    defaultWeight: 400,
    previewSample: '05:14 AM SESSION',
  },
  {
    id: 'playfair',
    label: 'Playfair Display',
    category: 'Editorial',
    cssFamily: '"Playfair Display", Georgia, serif',
    defaultWeight: 700,
    previewSample: 'Quiet precision wins.',
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    category: 'Mono',
    cssFamily: '"JetBrains Mono", ui-monospace, monospace',
    defaultWeight: 500,
    previewSample: 'REC 24FPS · ISO 800',
  },
  {
    id: 'inter',
    label: 'Inter',
    category: 'Clean Sans',
    cssFamily: '"Inter", system-ui, sans-serif',
    defaultWeight: 600,
    previewSample: 'Ship cleaner stories.',
  },
  {
    id: 'caveat',
    label: 'Caveat',
    category: 'Hand',
    cssFamily: '"Caveat", cursive',
    defaultWeight: 700,
    previewSample: 'look right here',
  },
];

export function getCuratedFont(fontId: CuratedFontId): CuratedFontOption {
  return CURATED_FONTS.find((f) => f.id === fontId) ?? CURATED_FONTS[0];
}

export const DEFAULT_GRADE: ColorGradeSettings = {
  exposure: 0,
  contrast: 0,
  highlightsShadows: 0,
  warmth: 0,
  matteLift: 0,
  saturation: 0,
  vignette: 0,
  filmGrain: 0,
  halation: 0,
  readabilityScrim: 30,
};

export interface TastePackPreset {
  id: TastePackId;
  name: string;
  tagline: string;
  swatchHex: [string, string, string];
  backgroundColor: string;
  accentColor: string;
  textColor: string;
  headlineFont: CuratedFontId;
  subheadFont: CuratedFontId;
  tagFont: CuratedFontId;
  headlineUppercase: boolean;
  grade: ColorGradeSettings;
  defaultGraphicKinds: GraphicOverlayKind[];
}

export const UNIVERSAL_TASTE_PACKS: TastePackPreset[] = [
  {
    id: 'night-cinema',
    name: 'Night Cinema',
    tagline: 'Deep studio contrast, subtle halation & crisp 24fps HUD',
    swatchHex: ['#08090A', '#191A1F', '#38BDF8'],
    backgroundColor: '#08090A',
    accentColor: '#38BDF8',
    textColor: '#F7F8F8',
    headlineFont: 'oswald',
    subheadFont: 'inter',
    tagFont: 'jetbrains-mono',
    headlineUppercase: true,
    grade: {
      exposure: -4,
      contrast: 18,
      highlightsShadows: -10,
      warmth: -8,
      matteLift: 10,
      saturation: -6,
      vignette: 38,
      filmGrain: 22,
      halation: 26,
      readabilityScrim: 46,
    },
    defaultGraphicKinds: ['viewfinder-hud', 'timestamp'],
  },
  {
    id: 'raw-documentary',
    name: 'Raw Documentary',
    tagline: '35mm grain, lifted blacks & unpolished field-note energy',
    swatchHex: ['#141413', '#52524C', '#D6D3C8'],
    backgroundColor: '#10100F',
    accentColor: '#E5DFCE',
    textColor: '#F3F0E6',
    headlineFont: 'bebas',
    subheadFont: 'jetbrains-mono',
    tagFont: 'jetbrains-mono',
    headlineUppercase: true,
    grade: {
      exposure: -2,
      contrast: 12,
      highlightsShadows: 8,
      warmth: 6,
      matteLift: 24,
      saturation: -26,
      vignette: 28,
      filmGrain: 42,
      halation: 10,
      readabilityScrim: 38,
    },
    defaultGraphicKinds: ['film-border-35mm', 'timestamp'],
  },
  {
    id: 'clean-tech',
    name: 'Clean Tech / Founder',
    tagline: 'High-clarity neutral grade, glass callouts & sharp Inter type',
    swatchHex: ['#0B0F17', '#1D283A', '#38BDF8'],
    backgroundColor: '#0A0D12',
    accentColor: '#38BDF8',
    textColor: '#F8FAFC',
    headlineFont: 'inter',
    subheadFont: 'inter',
    tagFont: 'jetbrains-mono',
    headlineUppercase: false,
    grade: {
      exposure: 4,
      contrast: 10,
      highlightsShadows: 10,
      warmth: -4,
      matteLift: 4,
      saturation: 2,
      vignette: 14,
      filmGrain: 6,
      halation: 4,
      readabilityScrim: 40,
    },
    defaultGraphicKinds: ['hairline-divider', 'glass-callout'],
  },
  {
    id: 'sport-performance',
    name: 'Sport / Performance',
    tagline: 'Punchy kinetic contrast, metric telemetry & condensed impact',
    swatchHex: ['#090B0E', '#1F2933', '#22C55E'],
    backgroundColor: '#080A0C',
    accentColor: '#A3E635',
    textColor: '#FFFFFF',
    headlineFont: 'bebas',
    subheadFont: 'inter',
    tagFont: 'jetbrains-mono',
    headlineUppercase: true,
    grade: {
      exposure: 2,
      contrast: 28,
      highlightsShadows: -6,
      warmth: -6,
      matteLift: 2,
      saturation: 14,
      vignette: 26,
      filmGrain: 12,
      halation: 8,
      readabilityScrim: 44,
    },
    defaultGraphicKinds: ['corner-accents', 'stat-bar'],
  },
  {
    id: 'editorial-magazine',
    name: 'Editorial Magazine',
    tagline: 'Refined serif hierarchy, hairline framing & print-ready tone',
    swatchHex: ['#141210', '#3A332D', '#7dd3fc'],
    backgroundColor: '#12100E',
    accentColor: '#7dd3fc',
    textColor: '#FAF7F2',
    headlineFont: 'playfair',
    subheadFont: 'inter',
    tagFont: 'jetbrains-mono',
    headlineUppercase: false,
    grade: {
      exposure: 2,
      contrast: 14,
      highlightsShadows: 6,
      warmth: 10,
      matteLift: 14,
      saturation: -12,
      vignette: 22,
      filmGrain: 16,
      halation: 12,
      readabilityScrim: 42,
    },
    defaultGraphicKinds: ['hairline-divider', 'corner-accents'],
  },
  {
    id: 'warm-minimalist',
    name: 'Warm Minimalist',
    tagline: 'Sunlit matte warmth, soft grain & understated studio framing',
    swatchHex: ['#1A1612', '#6B5847', '#7dd3fc'],
    backgroundColor: '#171411',
    accentColor: '#7dd3fc',
    textColor: '#FDF8F2',
    headlineFont: 'inter',
    subheadFont: 'playfair',
    tagFont: 'jetbrains-mono',
    headlineUppercase: false,
    grade: {
      exposure: 6,
      contrast: 4,
      highlightsShadows: 14,
      warmth: 22,
      matteLift: 18,
      saturation: -4,
      vignette: 16,
      filmGrain: 14,
      halation: 18,
      readabilityScrim: 34,
    },
    defaultGraphicKinds: ['polaroid-frame'],
  },
];

function mapVisualKitFontPairing(pairingId?: string): {
  headline: CuratedFontId;
  subhead: CuratedFontId;
} {
  const norm = String(pairingId || '').toLowerCase();
  if (norm.includes('serif') || norm.includes('editorial') || norm.includes('playfair')) {
    return { headline: 'playfair', subhead: 'inter' };
  }
  if (norm.includes('mono') || norm.includes('tech')) {
    return { headline: 'inter', subhead: 'jetbrains-mono' };
  }
  if (norm.includes('condensed') || norm.includes('oswald') || norm.includes('bold')) {
    return { headline: 'oswald', subhead: 'inter' };
  }
  return { headline: 'oswald', subhead: 'inter' };
}

export function buildBrandKitTastePack(visualKit?: VisualKitSummary | null): TastePackPreset {
  const primary =
    visualKit?.primaryAccentHex && /^#[0-9a-fA-F]{3,8}$/.test(visualKit.primaryAccentHex)
      ? visualKit.primaryAccentHex
      : '#38BDF8';
  const secondary =
    visualKit?.secondaryAccentHex && /^#[0-9a-fA-F]{3,8}$/.test(visualKit.secondaryAccentHex)
      ? visualKit.secondaryAccentHex
      : '#8B5CF6';
  const fonts = mapVisualKitFontPairing(visualKit?.fontPairingId);
  const rawScrim = visualKit?.scrimIntensity;
  const scrim =
    typeof rawScrim === 'number' && Number.isFinite(rawScrim)
      ? Math.max(0, Math.min(85, Math.round(rawScrim)))
      : typeof rawScrim === 'string'
        ? rawScrim.toLowerCase().includes('light') || rawScrim.toLowerCase().includes('subtle')
          ? 26
          : rawScrim.toLowerCase().includes('heavy') ||
              rawScrim.toLowerCase().includes('cinema') ||
              rawScrim.toLowerCase().includes('strong')
            ? 58
            : 42
        : 42;

  return {
    id: 'brand-kit',
    name: 'My Brand Kit',
    tagline: 'Synced directly from your Creator DNA Visual Kit',
    swatchHex: ['#0B0E11', secondary, primary],
    backgroundColor: '#0B0E11',
    accentColor: primary,
    textColor: '#F5F7FA',
    headlineFont: fonts.headline,
    subheadFont: fonts.subhead,
    tagFont: 'jetbrains-mono',
    headlineUppercase: fonts.headline === 'oswald' || fonts.headline === 'bebas',
    grade: {
      exposure: 2,
      contrast: 14,
      highlightsShadows: 4,
      warmth: 2,
      matteLift: 8,
      saturation: 0,
      vignette: 22,
      filmGrain: 14,
      halation: 12,
      readabilityScrim: scrim,
    },
    defaultGraphicKinds: ['corner-accents', 'hairline-divider'],
  };
}

export function getTastePackById(
  id: TastePackId,
  visualKit?: VisualKitSummary | null
): TastePackPreset {
  if (id === 'brand-kit') {
    return buildBrandKitTastePack(visualKit);
  }
  return UNIVERSAL_TASTE_PACKS.find((p) => p.id === id) ?? UNIVERSAL_TASTE_PACKS[0];
}

export interface GraphicCatalogItem {
  kind: GraphicOverlayKind;
  label: string;
  shortDesc: string;
}

export const GRAPHIC_OVERLAY_CATALOG: GraphicCatalogItem[] = [
  { kind: 'viewfinder-hud', label: 'Viewfinder HUD', shortDesc: 'REC ● · 24fps + brackets' },
  { kind: 'timestamp', label: 'Timestamp', shortDesc: '05:14 AM · LOCATION' },
  { kind: 'hairline-divider', label: 'Hairline Rule', shortDesc: 'Crisp 1px precision divider' },
  { kind: 'glass-callout', label: 'Glass Callout', shortDesc: 'Frosted editorial note pill' },
  { kind: 'stat-bar', label: 'Stat / Metric Bar', shortDesc: 'Clean progress & KPI readout' },
  { kind: 'film-border-35mm', label: '35mm Film Frame', shortDesc: 'Sprockets & cinema frame code' },
  { kind: 'polaroid-frame', label: 'Cinema Matte', shortDesc: 'Gallery border & caption mat' },
  { kind: 'hand-arrow', label: 'Hand Arrow', shortDesc: 'Rotatable & flippable pointer' },
  { kind: 'underline-stroke', label: 'Accent Underline', shortDesc: 'Kinetic brush stroke underline' },
  { kind: 'highlighter-swipe', label: 'Highlighter Swipe', shortDesc: 'Translucent marker band' },
  { kind: 'corner-accents', label: 'Corner Brackets', shortDesc: 'Minimal L-crop registration marks' },
];

let overlayCounter = 1;

export function createGraphicOverlay(
  kind: GraphicOverlayKind,
  accentColor = '#38BDF8'
): GraphicOverlayLayer {
  const id = `gfx-${kind}-${Date.now().toString(36)}-${overlayCounter++}`;
  switch (kind) {
    case 'viewfinder-hud':
      return {
        id,
        kind,
        visible: true,
        x: 0.5,
        y: 0.5,
        scale: 1,
        rotation: 0,
        flipX: false,
        color: '#F5F7FA',
        secondaryColor: '#EF4444',
        strokeWidth: 2,
        opacity: 0.88,
        label: 'REC',
        sublabel: '24FPS · 1/50 · ISO 800',
      };
    case 'timestamp':
      return {
        id,
        kind,
        visible: true,
        x: 0.5,
        y: 0.16,
        scale: 1,
        rotation: 0,
        flipX: false,
        color: '#F5F7FA',
        strokeWidth: 2,
        opacity: 0.9,
        label: '05:14 AM · STUDIO LOG',
      };
    case 'hairline-divider':
      return {
        id,
        kind,
        visible: true,
        x: 0.5,
        y: 0.63,
        scale: 1,
        rotation: 0,
        flipX: false,
        color: accentColor,
        strokeWidth: 2,
        opacity: 0.85,
      };
    case 'glass-callout':
      return {
        id,
        kind,
        visible: true,
        x: 0.5,
        y: 0.24,
        scale: 1,
        rotation: 0,
        flipX: false,
        color: '#F8FAFC',
        secondaryColor: accentColor,
        strokeWidth: 2,
        opacity: 0.96,
        label: 'KEY TAKEAWAY',
        sublabel: 'Save this framing for your next shoot',
      };
    case 'stat-bar':
      return {
        id,
        kind,
        visible: true,
        x: 0.5,
        y: 0.82,
        scale: 1,
        rotation: 0,
        flipX: false,
        color: accentColor,
        secondaryColor: '#F5F7FA',
        strokeWidth: 2,
        opacity: 0.95,
        label: 'RETENTION SIGNAL',
        sublabel: '84%',
        metricValue: 84,
      };
    case 'film-border-35mm':
      return {
        id,
        kind,
        visible: true,
        x: 0.5,
        y: 0.5,
        scale: 1,
        rotation: 0,
        flipX: false,
        color: '#E5DFCE',
        strokeWidth: 2,
        opacity: 0.92,
        label: 'KODAK 400TX · 24A',
      };
    case 'polaroid-frame':
      return {
        id,
        kind,
        visible: true,
        x: 0.5,
        y: 0.5,
        scale: 1,
        rotation: 0,
        flipX: false,
        color: '#F4F1EA',
        strokeWidth: 2,
        opacity: 0.98,
        label: 'ARCHIVE FRAME 01',
      };
    case 'hand-arrow':
      return {
        id,
        kind,
        visible: true,
        x: 0.64,
        y: 0.54,
        scale: 1,
        rotation: -16,
        flipX: false,
        color: accentColor,
        strokeWidth: 6,
        opacity: 0.95,
      };
    case 'underline-stroke':
      return {
        id,
        kind,
        visible: true,
        x: 0.5,
        y: 0.75,
        scale: 1,
        rotation: -1.5,
        flipX: false,
        color: accentColor,
        strokeWidth: 8,
        opacity: 0.92,
      };
    case 'highlighter-swipe':
      return {
        id,
        kind,
        visible: true,
        x: 0.5,
        y: 0.69,
        scale: 1,
        rotation: -1,
        flipX: false,
        color: accentColor,
        strokeWidth: 4,
        opacity: 0.42,
      };
    case 'corner-accents':
    default:
      return {
        id,
        kind: 'corner-accents',
        visible: true,
        x: 0.5,
        y: 0.5,
        scale: 1,
        rotation: 0,
        flipX: false,
        color: accentColor,
        strokeWidth: 3,
        opacity: 0.85,
      };
  }
}

export function createDefaultTextLayers(
  pack: TastePackPreset,
  copy?: {
    headline?: string;
    subhead?: string;
    tag?: string;
    cta?: string;
    watermarkHandle?: string;
  }
): TextLayer[] {
  const baseId = Date.now().toString(36);
  const layers: TextLayer[] = [
    {
      id: `txt-tag-${baseId}`,
      role: 'tag',
      text:
        copy?.tag?.trim() ||
        (copy?.watermarkHandle
          ? `@${copy.watermarkHandle.replace(/^@/, '')}`
          : translateFromActiveLanguage('visual:tastePacks.defaultTag', undefined, 'STUDIO DISPATCH · 01')),
      visible: true,
      x: 0.5,
      y: 0.19,
      maxWidthRatio: 0.82,
      fontId: pack.tagFont,
      fontSize: 28,
      fontWeight: 500,
      uppercase: true,
      align: 'center',
      letterSpacing: 4,
      lineHeight: 1.25,
      color: pack.accentColor,
      shadow: true,
      outline: false,
      pillBackground: false,
      pillColor: 'rgba(11, 14, 17, 0.72)',
      opacity: 0.95,
    },
    {
      id: `txt-headline-${baseId}`,
      role: 'headline',
      text:
        copy?.headline?.trim() ||
        translateFromActiveLanguage(
          'visual:tastePacks.defaultHeadline',
          undefined,
          'Build visuals people pause to study.'
        ),
      visible: true,
      x: 0.5,
      y: 0.66,
      maxWidthRatio: 0.84,
      fontId: pack.headlineFont,
      fontSize: 82,
      fontWeight: 700,
      uppercase: pack.headlineUppercase,
      align: 'center',
      letterSpacing: pack.headlineUppercase ? 2 : -1,
      lineHeight: 1.06,
      color: pack.textColor,
      shadow: true,
      outline: false,
      pillBackground: false,
      pillColor: 'rgba(11, 14, 17, 0.78)',
      opacity: 1,
    },
    {
      id: `txt-subhead-${baseId}`,
      role: 'subhead',
      text:
        copy?.subhead?.trim() ||
        translateFromActiveLanguage(
          'visual:tastePacks.defaultSubhead',
          undefined,
          'Drop any photo, dial in your grade, and export sharp 9:16 or 4:5 frames.'
        ),
      visible: true,
      x: 0.5,
      y: 0.78,
      maxWidthRatio: 0.78,
      fontId: pack.subheadFont,
      fontSize: 34,
      fontWeight: 500,
      uppercase: false,
      align: 'center',
      letterSpacing: 0,
      lineHeight: 1.35,
      color: '#DCE4EC',
      shadow: true,
      outline: false,
      pillBackground: false,
      pillColor: 'rgba(11, 14, 17, 0.65)',
      opacity: 0.92,
    },
  ];

  if (copy?.cta?.trim()) {
    layers.push({
      id: `txt-cta-${baseId}`,
      role: 'cta-pill',
      text: copy.cta.trim(),
      visible: true,
      x: 0.5,
      y: 0.86,
      maxWidthRatio: 0.7,
      fontId: 'inter',
      fontSize: 30,
      fontWeight: 700,
      uppercase: true,
      align: 'center',
      letterSpacing: 2,
      lineHeight: 1.2,
      color: '#0B0E11',
      shadow: false,
      outline: false,
      pillBackground: true,
      pillColor: pack.accentColor,
      opacity: 1,
    });
  }

  return layers;
}

export function createInitialSlide(
  index: number,
  packId: TastePackId = 'night-cinema',
  visualKit?: VisualKitSummary | null,
  copy?: {
    title?: string;
    headline?: string;
    subhead?: string;
    tag?: string;
    cta?: string;
  }
): VisualSlide {
  const pack = getTastePackById(packId, visualKit);
  return {
    id: `slide-${Date.now().toString(36)}-${index}`,
    title: copy?.title?.trim() || `Slide ${index + 1}`,
    tastePackId: pack.id,
    layoutMode: 'single',
    backgroundColor: pack.backgroundColor,
    grade: { ...pack.grade },
    photos: [
      { slotIndex: 0, src: null, imageNoteId: null, label: '', offsetX: 0, offsetY: 0, zoom: 1 },
      { slotIndex: 1, src: null, imageNoteId: null, label: '', offsetX: 0, offsetY: 0, zoom: 1 },
      { slotIndex: 2, src: null, imageNoteId: null, label: '', offsetX: 0, offsetY: 0, zoom: 1 },
    ],
    graphics: pack.defaultGraphicKinds.map((kind) =>
      createGraphicOverlay(kind, pack.accentColor)
    ),
    texts: createDefaultTextLayers(pack, {
      ...copy,
      watermarkHandle: visualKit?.showWatermark ? visualKit?.watermarkHandle : undefined,
    }),
  };
}
