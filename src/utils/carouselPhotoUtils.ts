import type { StyleDNA } from '../types/script';

// ============================================================================
// PHOTO DECODE & MIME SNIFFING HELPERS (RESILIENT CLOUD SYNC)
// ============================================================================

export type PhotoDecodeFailureKind = 'empty_blob' | 'heic_unsupported' | 'decode_failed';

export class PhotoDecodeSyncError extends Error {
  readonly kind: PhotoDecodeFailureKind;
  readonly isPermanent: boolean;

  constructor(message: string, kind: PhotoDecodeFailureKind, isPermanent = true) {
    super(message);
    this.name = 'PhotoDecodeSyncError';
    this.kind = kind;
    this.isPermanent = isPermanent;
  }
}

export function sniffImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 4) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return 'image/gif';
  }

  // RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // ISO BMFF / HEIC / HEIF / AVIF: ....ftyp<brand>
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (brand === 'avif' || brand === 'avis') {
      return 'image/avif';
    }
    if (
      brand === 'heic' ||
      brand === 'heix' ||
      brand === 'hevc' ||
      brand === 'hevx' ||
      brand === 'mif1' ||
      brand === 'msf1' ||
      brand === 'heis' ||
      brand === 'heim'
    ) {
      return 'image/heic';
    }
  }

  // BMP: 42 4D
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }

  return null;
}

export function resolveEffectiveImageMime(
  blobType: string | null | undefined,
  bytes: Uint8Array,
  fileName?: string
): string {
  const sniffed = sniffImageMimeFromBytes(bytes);
  if (sniffed) return sniffed;

  const cleanType = String(blobType || '').trim().toLowerCase();
  if (cleanType && cleanType.startsWith('image/') && cleanType !== 'image/*') {
    return cleanType;
  }

  const lowerName = String(fileName || '').trim().toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.gif')) return 'image/gif';
  if (lowerName.endsWith('.heic')) return 'image/heic';
  if (lowerName.endsWith('.heif')) return 'image/heif';
  if (lowerName.endsWith('.avif')) return 'image/avif';

  return 'image/jpeg';
}

export function isDirectlySyncableRasterMime(mimeType: string): boolean {
  const m = String(mimeType || '').trim().toLowerCase();
  return (
    m === 'image/jpeg' ||
    m === 'image/jpg' ||
    m === 'image/png' ||
    m === 'image/webp'
  );
}

export function bytesToBase64DataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return `data:${mimeType};base64,${base64}`;
}

export function isHeicOrHeifMime(mimeType: string): boolean {
  const m = String(mimeType || '').trim().toLowerCase();
  return m === 'image/heic' || m === 'image/heif';
}

export function buildPhotoDecodeFailureError(
  bytesLength: number,
  effectiveMime: string
): PhotoDecodeSyncError {
  if (bytesLength === 0) {
    return new PhotoDecodeSyncError(
      'This local photo file is empty and was skipped from cloud sync.',
      'empty_blob',
      true
    );
  }
  if (isHeicOrHeifMime(effectiveMime)) {
    return new PhotoDecodeSyncError(
      'This iPhone HEIC photo format could not be converted in this browser. Your photo remains saved locally; export or upload as JPG/PNG for cross-device sync.',
      'heic_unsupported',
      true
    );
  }
  return new PhotoDecodeSyncError(
    'Could not decode photo for cloud sync.',
    'decode_failed',
    true
  );
}

// ============================================================================
// CAROUSEL DESIGN TYPES & CONSTANTS
// ============================================================================

export type CarouselAspectRatio = '4:5' | '3:4' | '16:9';
export type CarouselBadgeCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type CarouselBadgeKind =
  | 'exif-pill'
  | 'progress-dots'
  | 'progress-counter'
  | 'swipe-arrow'
  | 'before-after';

export interface CarouselSlideBadge {
  id: string;
  kind: CarouselBadgeKind;
  label: string;
  corner: CarouselBadgeCorner;
  accentColor: string;
}

export type CarouselFrameStyle = 'none' | 'hairline' | 'editorial-mat' | 'cinema-bars';

export type CarouselScrimType =
  | 'none'
  | 'bottom'
  | 'top'
  | 'vignette'
  | 'full'
  | 'mid-fade-bottom'
  | 'mid-fade-top'
  | 'mid-split-bottom';

export type CarouselTextAlign = 'left' | 'center' | 'right';
export type CarouselTextBackdrop = 'none' | 'frost' | 'solid';
export type CarouselTextEffect =
  | 'none'
  | 'highlight-bar'
  | 'hard-shadow'
  | 'soft-glow'
  | 'outline';
export type CarouselTextTransform = 'none' | 'uppercase' | 'lowercase';
export type CarouselSlideTransition = 'none' | 'slide' | 'fade' | 'zoom' | 'blur-dissolve';
export type CarouselOverlayDirection = 'bottom' | 'top' | 'left' | 'right' | 'center';
export type CarouselDisplacementWavePreset =
  | 'none'
  | 'curved'
  | 'ripple'
  | 'glitch'
  | 'wavy'
  | 'liquid';

export interface CarouselOverlayEffects {
  direction: CarouselOverlayDirection;
  stretchX: number;
  stretchY: number;
  curveDepth: number;
  displacementPreset: CarouselDisplacementWavePreset;
  displacementIntensity: number;
}

export interface CarouselImageAdjustments {
  brightness: number;
  contrast: number;
  saturation: number;
  blur: number;
}

export interface CarouselPanoramicSlice {
  groupId: string;
  spanCount: 2 | 3;
  sliceIndex: number;
}

export interface CarouselProtectedZone {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export interface CarouselTextLayer {
  id: string;
  role: 'headline' | 'body' | 'kicker' | 'custom';
  text: string;
  x: number;
  y: number;
  maxWidth: number;
  fontFamily: string;
  accentFontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  align: CarouselTextAlign;
  textTransform: CarouselTextTransform;
  italic: boolean;
  color: string;
  accentColor: string;
  shadowStrength: number;
  backdrop: CarouselTextBackdrop;
  backdropColor: string;
  textEffect?: CarouselTextEffect;
  effectColor?: string;
  effectStrength?: number;
  rotation: number;
}

export interface CarouselSlideDesign {
  backgroundColor?: string;
  scrim: {
    type: CarouselScrimType;
    opacity: number;
    color: string;
  };
  protectedZones: CarouselProtectedZone[];
  textLayers: CarouselTextLayer[];
  photoId?: string;
  photoName?: string;
  photoPanX: number;
  photoPanY: number;
  photoZoom: number;
  panoramic?: CarouselPanoramicSlice;
  overlayEffects?: CarouselOverlayEffects;
  imageAdjustments?: CarouselImageAdjustments;
  filmGrain?: number;
  frameStyle?: CarouselFrameStyle;
  badges?: CarouselSlideBadge[];
  appliedPresetId?: string;
  aiReasoning?: string;
  aiSnapshot?: {
    scrim: {
      type: CarouselScrimType;
      opacity: number;
      color: string;
    };
    textLayers: CarouselTextLayer[];
  };
}

export type CarouselStyleReferenceRole = 'both' | 'font' | 'visual';

export interface CarouselStyleReference {
  id: string;
  name: string;
  role: CarouselStyleReferenceRole;
  creatorHandle?: string;
  sourceUrl?: string;
  tagline: string;
  headlineFont: string;
  accentFont: string;
  bodyFont: string;
  headlineWeight: number;
  headlineTransform: CarouselTextTransform;
  headlineLetterSpacing: number;
  headlineSizeRatio: number;
  bodySizeRatio: number;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  defaultScrimType: CarouselScrimType;
  defaultScrimOpacity: number;
  defaultScrimColor: string;
  defaultShadowStrength: number;
  defaultAlign: CarouselTextAlign;
  placementBias: string;
  visualRules: string;
  typographyNotes: string;
  isBuiltIn?: boolean;
  createdAt: string;
}

export type CarouselFontCombinationCategory = 'editorial' | 'bold' | 'modern' | 'warm';

export interface CarouselFontCombination {
  id: string;
  name: string;
  category: CarouselFontCombinationCategory;
  vibeTag: string;
  headlineFont: string;
  accentFont: string;
  bodyFont: string;
  paletteId: string;
  headlineWeight?: number;
  headlineTransform?: CarouselTextTransform;
  letterSpacing?: number;
  italic?: boolean;
  textEffect?: CarouselTextEffect;
}

export interface CarouselColorPalette {
  id: string;
  name: string;
  primaryText: string;
  secondaryText: string;
  accentText: string;
  scrimColor: string;
  scrimOpacity: number;
  scrimType?: CarouselScrimType;
  backgroundColor?: string;
  backdropColor?: string;
}

export interface CarouselVisualTemplate {
  id: string;
  name: string;
  tagline: string;
  previewGradient: string;
  scrimType: CarouselScrimType;
  scrimColor: string;
  scrimOpacity: number;
  backgroundColor: string;
  frameStyle?: CarouselFrameStyle;
  filmGrain?: number;
  primaryText: string;
  secondaryText: string;
  accentText: string;
}

export interface StyleDnaBrandPalettePreset {
  id: string;
  label: string;
  primaryText: string;
  secondaryText: string;
  accentText: string;
  scrimColor: string;
  scrimOpacity: number;
  scrimType?: CarouselScrimType;
  backgroundColor?: string;
  headlineFont?: string;
  accentFont?: string;
  bodyFont?: string;
}

export interface ReadabilityEvaluation {
  status: 'high' | 'medium' | 'low';
  label: string;
  recommendation: string;
  contrastRatio: number;
}

export type CarouselLayoutIssueKind = 'clipping' | 'subject-block' | 'overlap' | 'orientation';

export interface CarouselLayoutIssue {
  kind: CarouselLayoutIssueKind;
  message: string;
  layerIds: string[];
}

export const CAROUSEL_SAFE_MARGIN_PCT = {
  top: 6,
  right: 6,
  bottom: 6,
  left: 6,
} as const;

export const CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT = 3;

export const CAROUSEL_FONT_OPTIONS: readonly {
  id: string;
  family: string;
  label: string;
  category: 'display' | 'sans' | 'serif' | 'script' | 'mono';
}[] = [
  // Display
  { id: 'oswald', family: 'Oswald', label: 'Oswald', category: 'display' },
  { id: 'anton', family: 'Anton', label: 'Anton', category: 'display' },
  { id: 'barlow-condensed', family: 'Barlow Condensed', label: 'Barlow Condensed', category: 'display' },
  { id: 'syne', family: 'Syne', label: 'Syne', category: 'display' },
  { id: 'bricolage-grotesque', family: 'Bricolage Grotesque', label: 'Bricolage Grotesque', category: 'display' },
  { id: 'outfit', family: 'Outfit', label: 'Outfit', category: 'display' },
  // Sans
  { id: 'montserrat', family: 'Montserrat', label: 'Montserrat', category: 'sans' },
  { id: 'dm-sans', family: 'DM Sans', label: 'DM Sans', category: 'sans' },
  { id: 'plus-jakarta-sans', family: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans', category: 'sans' },
  { id: 'space-grotesk', family: 'Space Grotesk', label: 'Space Grotesk', category: 'sans' },
  { id: 'inter', family: 'Inter', label: 'Inter', category: 'sans' },
  { id: 'manrope', family: 'Manrope', label: 'Manrope', category: 'sans' },
  { id: 'figtree', family: 'Figtree', label: 'Figtree', category: 'sans' },
  { id: 'work-sans', family: 'Work Sans', label: 'Work Sans', category: 'sans' },
  { id: 'raleway', family: 'Raleway', label: 'Raleway', category: 'sans' },
  { id: 'lato', family: 'Lato', label: 'Lato', category: 'sans' },
  { id: 'open-sans', family: 'Open Sans', label: 'Open Sans', category: 'sans' },
  { id: 'nunito', family: 'Nunito', label: 'Nunito', category: 'sans' },
  { id: 'karla', family: 'Karla', label: 'Karla', category: 'sans' },
  { id: 'ibm-plex-sans', family: 'IBM Plex Sans', label: 'IBM Plex Sans', category: 'sans' },
  { id: 'roboto', family: 'Roboto', label: 'Roboto', category: 'sans' },
  // Serif
  { id: 'playfair-display', family: 'Playfair Display', label: 'Playfair Display', category: 'serif' },
  { id: 'cormorant-garamond', family: 'Cormorant Garamond', label: 'Cormorant Garamond', category: 'serif' },
  { id: 'fraunces', family: 'Fraunces', label: 'Fraunces', category: 'serif' },
  { id: 'instrument-serif', family: 'Instrument Serif', label: 'Instrument Serif', category: 'serif' },
  { id: 'bodoni-moda', family: 'Bodoni Moda', label: 'Bodoni Moda', category: 'serif' },
  { id: 'dm-serif-display', family: 'DM Serif Display', label: 'DM Serif Display', category: 'serif' },
  { id: 'eb-garamond', family: 'EB Garamond', label: 'EB Garamond', category: 'serif' },
  { id: 'lora', family: 'Lora', label: 'Lora', category: 'serif' },
  { id: 'newsreader', family: 'Newsreader', label: 'Newsreader', category: 'serif' },
  { id: 'merriweather', family: 'Merriweather', label: 'Merriweather', category: 'serif' },
  { id: 'source-serif-4', family: 'Source Serif 4', label: 'Source Serif 4', category: 'serif' },
  { id: 'prata', family: 'Prata', label: 'Prata', category: 'serif' },
  // Script
  { id: 'caveat', family: 'Caveat', label: 'Caveat', category: 'script' },
  { id: 'dancing-script', family: 'Dancing Script', label: 'Dancing Script', category: 'script' },
  // Mono
  { id: 'jetbrains-mono', family: 'JetBrains Mono', label: 'JetBrains Mono', category: 'mono' },
  { id: 'space-mono', family: 'Space Mono', label: 'Space Mono', category: 'mono' },
];

export const CAROUSEL_COLOR_PALETTES: readonly CarouselColorPalette[] = [
  {
    id: 'pal-obsidian-amber',
    name: 'Darkroom Amber',
    primaryText: '#F8FAFC',
    secondaryText: '#CBD5E1',
    accentText: '#38bdf8',
    scrimColor: '#070B0E',
    scrimOpacity: 0.84,
    scrimType: 'bottom',
    backgroundColor: '#070B0E',
    backdropColor: '#0B1218',
  },
  {
    id: 'pal-cyan-noir',
    name: 'Cyan Cinema',
    primaryText: '#F1F5F9',
    secondaryText: '#A8BFC9',
    accentText: '#2BB3C0',
    scrimColor: '#060A0D',
    scrimOpacity: 0.84,
    scrimType: 'bottom',
    backgroundColor: '#060A0D',
    backdropColor: '#0B171D',
  },
  {
    id: 'pal-editorial-cream',
    name: 'Warm Ivory Dark',
    primaryText: '#FAF6EE',
    secondaryText: '#D6CFC2',
    accentText: '#38bdf8',
    scrimColor: '#12100E',
    scrimOpacity: 0.84,
    scrimType: 'vignette',
    backgroundColor: '#12100E',
    backdropColor: '#1B1815',
  },
  {
    id: 'pal-emerald-signal',
    name: 'Emerald Studio',
    primaryText: '#F8FAFC',
    secondaryText: '#CBD5E1',
    accentText: '#34D399',
    scrimColor: '#07110E',
    scrimOpacity: 0.84,
    scrimType: 'bottom',
    backgroundColor: '#07110E',
    backdropColor: '#0A1A15',
  },
  {
    id: 'pal-crimson-heat',
    name: 'Crimson Punch',
    primaryText: '#FFFFFF',
    secondaryText: '#E2E8F0',
    accentText: '#FB7185',
    scrimColor: '#12080B',
    scrimOpacity: 0.76,
    scrimType: 'bottom',
    backgroundColor: '#12080B',
    backdropColor: '#1F0D12',
  },
  {
    id: 'pal-electric-gold',
    name: 'Electric Gold',
    primaryText: '#FFFFFF',
    secondaryText: '#D4D4D8',
    accentText: '#FACC15',
    scrimColor: '#09090B',
    scrimOpacity: 0.76,
    scrimType: 'bottom',
    backgroundColor: '#09090B',
    backdropColor: '#141418',
  },
  {
    id: 'pal-ice-cobalt',
    name: 'Ice Cobalt',
    primaryText: '#F0F9FF',
    secondaryText: '#BAE6FD',
    accentText: '#38BDF8',
    scrimColor: '#06101B',
    scrimOpacity: 0.74,
    scrimType: 'bottom',
    backgroundColor: '#06101B',
    backdropColor: '#0B1C2D',
  },
  {
    id: 'pal-violet-pulse',
    name: 'Ultraviolet',
    primaryText: '#FAF5FF',
    secondaryText: '#DDD6FE',
    accentText: '#C084FC',
    scrimColor: '#0D0816',
    scrimOpacity: 0.74,
    scrimType: 'vignette',
    backgroundColor: '#0D0816',
    backdropColor: '#160E24',
  },
  {
    id: 'pal-terracotta-night',
    name: 'Terracotta Night',
    primaryText: '#FFF7ED',
    secondaryText: '#FED7AA',
    accentText: '#38bdf8',
    scrimColor: '#160D09',
    scrimOpacity: 0.72,
    scrimType: 'bottom',
    backgroundColor: '#160D09',
    backdropColor: '#21140E',
  },
  {
    id: 'pal-monochrome-steel',
    name: 'Silver Film',
    primaryText: '#F4F4F5',
    secondaryText: '#A1A1AA',
    accentText: '#FFFFFF',
    scrimColor: '#090A0C',
    scrimOpacity: 0.74,
    scrimType: 'bottom',
    backgroundColor: '#090A0C',
    backdropColor: '#14161A',
  },
  {
    id: 'pal-acid-lime',
    name: 'Volt Signal',
    primaryText: '#F7FEE7',
    secondaryText: '#D9F99D',
    accentText: '#A3E635',
    scrimColor: '#090D07',
    scrimOpacity: 0.76,
    scrimType: 'bottom',
    backgroundColor: '#090D07',
    backdropColor: '#121A0E',
  },
  {
    id: 'pal-champagne-slate',
    name: 'Champagne Luxe',
    primaryText: '#FEF9EE',
    secondaryText: '#E7DEC9',
    accentText: '#E6B86A',
    scrimColor: '#0E1116',
    scrimOpacity: 0.72,
    scrimType: 'vignette',
    backgroundColor: '#0E1116',
    backdropColor: '#161B22',
  },
  {
    id: 'pal-paper-ink',
    name: 'Paper & Ink',
    primaryText: '#0F172A',
    secondaryText: '#334155',
    accentText: '#C2410C',
    scrimColor: '#FFFFFF',
    scrimOpacity: 0.96,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#FFFFFF',
    backdropColor: '#F1F5F9',
  },
  {
    id: 'pal-warm-sand',
    name: 'Warm Linen',
    primaryText: '#1C1917',
    secondaryText: '#44403C',
    accentText: '#38bdf8',
    scrimColor: '#FAF5EC',
    scrimOpacity: 0.95,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#FAF5EC',
    backdropColor: '#EFE6D5',
  },
  {
    id: 'pal-gallery-white',
    name: 'Gallery Minimal',
    primaryText: '#111827',
    secondaryText: '#4B5563',
    accentText: '#0E7490',
    scrimColor: '#F8FAFC',
    scrimOpacity: 0.96,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#F8FAFC',
    backdropColor: '#E2E8F0',
  },
  {
    id: 'pal-blush-editorial',
    name: 'Blush Print',
    primaryText: '#1F1619',
    secondaryText: '#57424A',
    accentText: '#BE123C',
    scrimColor: '#FFF5F6',
    scrimOpacity: 0.95,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#FFF5F6',
    backdropColor: '#FFE4E8',
  },
  {
    id: 'pal-sage-paper',
    name: 'Botanical Paper',
    primaryText: '#0F221A',
    secondaryText: '#345144',
    accentText: '#047857',
    scrimColor: '#F2F9F5',
    scrimOpacity: 0.95,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#F2F9F5',
    backdropColor: '#DCEEE4',
  },
  {
    id: 'pal-cobalt-print',
    name: 'Swiss Poster',
    primaryText: '#0B132B',
    secondaryText: '#3A506B',
    accentText: '#1D4ED8',
    scrimColor: '#F4F7FC',
    scrimOpacity: 0.96,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#F4F7FC',
    backdropColor: '#E2E8F6',
  },
  {
    id: 'pal-espresso-cream',
    name: 'Espresso Parchment',
    primaryText: '#2A1D17',
    secondaryText: '#5D4438',
    accentText: '#9A3412',
    scrimColor: '#F6EFE6',
    scrimOpacity: 0.95,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#F6EFE6',
    backdropColor: '#EAE0D2',
  },
  {
    id: 'pal-lavender-clean',
    name: 'Crisp Lilac',
    primaryText: '#1E1B4B',
    secondaryText: '#4338CA',
    accentText: '#7C3AED',
    scrimColor: '#F6F5FF',
    scrimOpacity: 0.95,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#F6F5FF',
    backdropColor: '#E8E5FF',
  },
  {
    id: 'pal-ochre-press',
    name: 'Newsprint Ochre',
    primaryText: '#18181B',
    secondaryText: '#52525B',
    accentText: '#38bdf8',
    scrimColor: '#FEFCE8',
    scrimOpacity: 0.95,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#FEFCE8',
    backdropColor: '#7dd3fc',
  },
  {
    id: 'pal-mint-deck',
    name: 'Glacier Deck',
    primaryText: '#082F49',
    secondaryText: '#0369A1',
    accentText: '#0284C7',
    scrimColor: '#F0F9FF',
    scrimOpacity: 0.95,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#F0F9FF',
    backdropColor: '#E0F2FE',
  },
  {
    id: 'pal-stone-black',
    name: 'Stone & Charcoal',
    primaryText: '#171717',
    secondaryText: '#404040',
    accentText: '#DC2626',
    scrimColor: '#F5F5F4',
    scrimOpacity: 0.96,
    scrimType: 'mid-fade-bottom',
    backgroundColor: '#F5F5F4',
    backdropColor: '#E7E5E4',
  },
  {
    id: 'pal-sunset-dusk',
    name: 'Golden Hour Fade',
    primaryText: '#FFFBEB',
    secondaryText: '#7dd3fc',
    accentText: '#38bdf8',
    scrimColor: '#19110B',
    scrimOpacity: 0.72,
    scrimType: 'bottom',
    backgroundColor: '#19110B',
    backdropColor: '#261A10',
  },
];

export const CAROUSEL_FONT_COMBINATIONS: readonly CarouselFontCombination[] = [
  // Editorial (5)
  {
    id: 'combo-editorial-noir',
    name: 'Editorial Noir',
    category: 'editorial',
    vibeTag: 'Serif + Script',
    headlineFont: 'Playfair Display',
    accentFont: 'Caveat',
    bodyFont: 'DM Sans',
    paletteId: 'pal-obsidian-amber',
    headlineWeight: 700,
    headlineTransform: 'none',
    letterSpacing: -0.01,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-cormorant-script',
    name: 'Atelier Luxury',
    category: 'editorial',
    vibeTag: 'High-Fashion Serif',
    headlineFont: 'Cormorant Garamond',
    accentFont: 'Dancing Script',
    bodyFont: 'Plus Jakarta Sans',
    paletteId: 'pal-champagne-slate',
    headlineWeight: 600,
    headlineTransform: 'none',
    letterSpacing: 0,
    italic: true,
    textEffect: 'none',
  },
  {
    id: 'combo-fraunces-journal',
    name: 'Kinfolk Story',
    category: 'editorial',
    vibeTag: 'Soft Magazine',
    headlineFont: 'Fraunces',
    accentFont: 'Playfair Display',
    bodyFont: 'Inter',
    paletteId: 'pal-warm-sand',
    headlineWeight: 700,
    headlineTransform: 'none',
    letterSpacing: -0.02,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-bodoni-vogue',
    name: 'Bodoni Contrast',
    category: 'editorial',
    vibeTag: 'Print Spread',
    headlineFont: 'Bodoni Moda',
    accentFont: 'Instrument Serif',
    bodyFont: 'Work Sans',
    paletteId: 'pal-paper-ink',
    headlineWeight: 700,
    headlineTransform: 'none',
    letterSpacing: -0.01,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-newsreader-essay',
    name: 'Substack Essay',
    category: 'editorial',
    vibeTag: 'Longform Proof',
    headlineFont: 'Newsreader',
    accentFont: 'Lora',
    bodyFont: 'IBM Plex Sans',
    paletteId: 'pal-editorial-cream',
    headlineWeight: 600,
    headlineTransform: 'none',
    letterSpacing: 0,
    italic: false,
    textEffect: 'none',
  },
  // Bold (5)
  {
    id: 'combo-oswald-punch',
    name: 'Cinema Condensed',
    category: 'bold',
    vibeTag: 'Stop-Scroll Hook',
    headlineFont: 'Oswald',
    accentFont: 'Caveat',
    bodyFont: 'DM Sans',
    paletteId: 'pal-obsidian-amber',
    headlineWeight: 700,
    headlineTransform: 'uppercase',
    letterSpacing: 0.03,
    italic: false,
    textEffect: 'hard-shadow',
  },
  {
    id: 'combo-anton-billboard',
    name: 'Billboard Impact',
    category: 'bold',
    vibeTag: 'Maximum Reach',
    headlineFont: 'Anton',
    accentFont: 'Montserrat',
    bodyFont: 'Inter',
    paletteId: 'pal-electric-gold',
    headlineWeight: 700,
    headlineTransform: 'uppercase',
    letterSpacing: 0.02,
    italic: false,
    textEffect: 'outline',
  },
  {
    id: 'combo-barlow-reel',
    name: 'Creator Breakdown',
    category: 'bold',
    vibeTag: 'Tall Condensed',
    headlineFont: 'Barlow Condensed',
    accentFont: 'JetBrains Mono',
    bodyFont: 'Figtree',
    paletteId: 'pal-cyan-noir',
    headlineWeight: 700,
    headlineTransform: 'uppercase',
    letterSpacing: 0.02,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-syne-avant',
    name: 'Syne Experimental',
    category: 'bold',
    vibeTag: 'Wide Display',
    headlineFont: 'Syne',
    accentFont: 'Space Mono',
    bodyFont: 'Manrope',
    paletteId: 'pal-acid-lime',
    headlineWeight: 800,
    headlineTransform: 'none',
    letterSpacing: -0.02,
    italic: false,
    textEffect: 'soft-glow',
  },
  {
    id: 'combo-bricolage-pop',
    name: 'Bricolage Punch',
    category: 'bold',
    vibeTag: 'Neo-Grotesk',
    headlineFont: 'Bricolage Grotesque',
    accentFont: 'Caveat',
    bodyFont: 'Plus Jakarta Sans',
    paletteId: 'pal-crimson-heat',
    headlineWeight: 800,
    headlineTransform: 'none',
    letterSpacing: -0.02,
    italic: false,
    textEffect: 'highlight-bar',
  },
  // Modern (5)
  {
    id: 'combo-jakarta-clean',
    name: 'Founder Playbook',
    category: 'modern',
    vibeTag: 'SaaS & Growth',
    headlineFont: 'Plus Jakarta Sans',
    accentFont: 'JetBrains Mono',
    bodyFont: 'Inter',
    paletteId: 'pal-gallery-white',
    headlineWeight: 700,
    headlineTransform: 'none',
    letterSpacing: -0.02,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-space-tech',
    name: 'Field Notes Mono',
    category: 'modern',
    vibeTag: 'Blueprint Grid',
    headlineFont: 'Space Grotesk',
    accentFont: 'Space Mono',
    bodyFont: 'IBM Plex Sans',
    paletteId: 'pal-ice-cobalt',
    headlineWeight: 700,
    headlineTransform: 'none',
    letterSpacing: -0.02,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-outfit-studio',
    name: 'Studio Geometric',
    category: 'modern',
    vibeTag: 'Clean Rounded',
    headlineFont: 'Outfit',
    accentFont: 'DM Sans',
    bodyFont: 'Karla',
    paletteId: 'pal-mint-deck',
    headlineWeight: 700,
    headlineTransform: 'none',
    letterSpacing: -0.01,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-montserrat-pro',
    name: 'Framework Pro',
    category: 'modern',
    vibeTag: 'Crisp Authority',
    headlineFont: 'Montserrat',
    accentFont: 'Caveat',
    bodyFont: 'Open Sans',
    paletteId: 'pal-cobalt-print',
    headlineWeight: 800,
    headlineTransform: 'none',
    letterSpacing: -0.01,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-manrope-swiss',
    name: 'Swiss Clarity',
    category: 'modern',
    vibeTag: 'Minimal Card',
    headlineFont: 'Manrope',
    accentFont: 'Space Mono',
    bodyFont: 'Lato',
    paletteId: 'pal-stone-black',
    headlineWeight: 700,
    headlineTransform: 'none',
    letterSpacing: -0.02,
    italic: false,
    textEffect: 'none',
  },
  // Warm (5)
  {
    id: 'combo-lora-story',
    name: 'Sunset Memoir',
    category: 'warm',
    vibeTag: 'Journal Entry',
    headlineFont: 'Lora',
    accentFont: 'Caveat',
    bodyFont: 'Nunito',
    paletteId: 'pal-sunset-dusk',
    headlineWeight: 600,
    headlineTransform: 'none',
    letterSpacing: 0,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-dm-serif-warm',
    name: 'Golden Serif',
    category: 'warm',
    vibeTag: 'Storyteller',
    headlineFont: 'DM Serif Display',
    accentFont: 'Dancing Script',
    bodyFont: 'DM Sans',
    paletteId: 'pal-terracotta-night',
    headlineWeight: 700,
    headlineTransform: 'none',
    letterSpacing: 0,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-garamond-poetic',
    name: 'Parchment Ink',
    category: 'warm',
    vibeTag: 'Classic Literary',
    headlineFont: 'EB Garamond',
    accentFont: 'Caveat',
    bodyFont: 'Lato',
    paletteId: 'pal-espresso-cream',
    headlineWeight: 600,
    headlineTransform: 'none',
    letterSpacing: 0,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-prata-hearth',
    name: 'Candlelight Serif',
    category: 'warm',
    vibeTag: 'Intimate Frame',
    headlineFont: 'Prata',
    accentFont: 'Cormorant Garamond',
    bodyFont: 'Raleway',
    paletteId: 'pal-ochre-press',
    headlineWeight: 600,
    headlineTransform: 'none',
    letterSpacing: 0,
    italic: false,
    textEffect: 'none',
  },
  {
    id: 'combo-merriweather-coffee',
    name: 'Warm Brew',
    category: 'warm',
    vibeTag: 'Approachable',
    headlineFont: 'Merriweather',
    accentFont: 'Caveat',
    bodyFont: 'Source Serif 4',
    paletteId: 'pal-blush-editorial',
    headlineWeight: 700,
    headlineTransform: 'none',
    letterSpacing: -0.01,
    italic: false,
    textEffect: 'none',
  },
];

export const CAROUSEL_TEXT_EFFECT_OPTIONS: readonly {
  id: CarouselTextEffect;
  label: string;
}[] = [
  { id: 'none', label: 'None' },
  { id: 'highlight-bar', label: 'Highlight Pill' },
  { id: 'hard-shadow', label: 'Hard Shadow' },
  { id: 'soft-glow', label: 'Soft Glow' },
  { id: 'outline', label: 'Outline Stroke' },
];

export const CAROUSEL_FRAME_STYLE_OPTIONS: readonly {
  id: CarouselFrameStyle;
  label: string;
}[] = [
  { id: 'none', label: 'None' },
  { id: 'hairline', label: 'Hairline' },
  { id: 'editorial-mat', label: 'Matte' },
  { id: 'cinema-bars', label: 'Cinema' },
];

export const CAROUSEL_TRANSITION_OPTIONS: readonly {
  id: CarouselSlideTransition;
  label: string;
}[] = [
  { id: 'none', label: 'Cut' },
  { id: 'slide', label: 'Slide' },
  { id: 'fade', label: 'Fade' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'blur-dissolve', label: 'Blur Dissolve' },
];

export const CAROUSEL_VISUAL_TEMPLATES: readonly CarouselVisualTemplate[] = [
  {
    id: 'tpl-darkroom-bottom',
    name: 'Darkroom Bottom Fade',
    tagline: 'Deep obsidian gradient grounding lower editorial copy',
    previewGradient: 'linear-gradient(to bottom, #1E293B 15%, rgba(7,11,14,0.6) 55%, #070B0E 92%)',
    scrimType: 'bottom',
    scrimColor: '#070B0E',
    scrimOpacity: 0.78,
    backgroundColor: '#070B0E',
    frameStyle: 'none',
    filmGrain: 0.06,
    primaryText: '#F8FAFC',
    secondaryText: '#CBD5E1',
    accentText: '#38bdf8',
  },
  {
    id: 'tpl-white-mid-fade',
    name: 'White Mid-Fade',
    tagline: 'Bright paper fade rising from below with crisp ink text',
    previewGradient: 'linear-gradient(to bottom, #334155 15%, rgba(255,255,255,0.5) 48%, #FFFFFF 75%)',
    scrimType: 'mid-fade-bottom',
    scrimColor: '#FFFFFF',
    scrimOpacity: 0.96,
    backgroundColor: '#FFFFFF',
    frameStyle: 'none',
    filmGrain: 0,
    primaryText: '#0F172A',
    secondaryText: '#334155',
    accentText: '#C2410C',
  },
  {
    id: 'tpl-warm-linen-split',
    name: 'Warm Linen Split',
    tagline: 'Editorial parchment bottom half with warm bronze accent',
    previewGradient: 'linear-gradient(to bottom, #3F372E 18%, rgba(250,245,236,0.5) 50%, #FAF5EC 74%)',
    scrimType: 'mid-split-bottom',
    scrimColor: '#FAF5EC',
    scrimOpacity: 0.96,
    backgroundColor: '#FAF5EC',
    frameStyle: 'hairline',
    filmGrain: 0.03,
    primaryText: '#1C1917',
    secondaryText: '#44403C',
    accentText: '#38bdf8',
  },
  {
    id: 'tpl-cinema-vignette',
    name: 'Cinema Vignette',
    tagline: 'Moody edge vignette + 35mm grain + letterbox bars',
    previewGradient: 'radial-gradient(circle, #334155 10%, #070B0E 85%)',
    scrimType: 'vignette',
    scrimColor: '#05080B',
    scrimOpacity: 0.74,
    backgroundColor: '#05080B',
    frameStyle: 'cinema-bars',
    filmGrain: 0.1,
    primaryText: '#FAF6EE',
    secondaryText: '#CBD5E1',
    accentText: '#2BB3C0',
  },
  {
    id: 'tpl-editorial-mat',
    name: 'Gallery Print Mat',
    tagline: 'Clean museum matte border around your full-bleed photo',
    previewGradient: 'linear-gradient(135deg, #F5F2EB 0%, #27323F 35%, #0B1116 100%)',
    scrimType: 'bottom',
    scrimColor: '#0B1116',
    scrimOpacity: 0.68,
    backgroundColor: '#F5F2EB',
    frameStyle: 'editorial-mat',
    filmGrain: 0.04,
    primaryText: '#F8FAFC',
    secondaryText: '#D7E2E7',
    accentText: '#38bdf8',
  },
  {
    id: 'tpl-top-header-fade',
    name: 'Top Hook Fade',
    tagline: 'Upper scrim holding bold top hooks over open lower photo',
    previewGradient: 'linear-gradient(to bottom, #070B0E 10%, rgba(7,11,14,0.55) 45%, #334155 90%)',
    scrimType: 'top',
    scrimColor: '#070B0E',
    scrimOpacity: 0.76,
    backgroundColor: '#070B0E',
    frameStyle: 'none',
    filmGrain: 0.04,
    primaryText: '#FFFFFF',
    secondaryText: '#CBD5E1',
    accentText: '#38BDF8',
  },
  {
    id: 'tpl-full-wash',
    name: 'Smoked Full Wash',
    tagline: 'Balanced full-frame dim wash for text-dense slides',
    previewGradient: 'linear-gradient(to bottom, #0C1318 0%, #152129 100%)',
    scrimType: 'full',
    scrimColor: '#080D11',
    scrimOpacity: 0.64,
    backgroundColor: '#080D11',
    frameStyle: 'hairline',
    filmGrain: 0.05,
    primaryText: '#F1F5F9',
    secondaryText: '#CBD5E1',
    accentText: '#34D399',
  },
  {
    id: 'tpl-clean-raw-frame',
    name: 'Minimal Hairline',
    tagline: 'Whisper-light gradient & razor hairline frame',
    previewGradient: 'linear-gradient(to bottom, #475569 0%, #0F172A 100%)',
    scrimType: 'bottom',
    scrimColor: '#070B0E',
    scrimOpacity: 0.48,
    backgroundColor: '#070B0E',
    frameStyle: 'hairline',
    filmGrain: 0.02,
    primaryText: '#FFFFFF',
    secondaryText: '#E2E8F0',
    accentText: '#38bdf8',
  },
];

export const BUILT_IN_CAROUSEL_STYLE_REFS: readonly CarouselStyleReference[] = [
  {
    id: 'style-ref-darkroom-editorial',
    name: 'Darkroom Editorial',
    role: 'both',
    creatorHandle: '@youtumax',
    tagline: 'High-contrast serif display + handwritten script accents over obsidian gradient',
    headlineFont: 'Playfair Display',
    accentFont: 'Caveat',
    bodyFont: 'DM Sans',
    headlineWeight: 700,
    headlineTransform: 'none',
    headlineLetterSpacing: -0.01,
    headlineSizeRatio: 1,
    bodySizeRatio: 1,
    primaryColor: '#F8FAFC',
    accentColor: '#38bdf8',
    secondaryColor: '#CBD5E1',
    defaultScrimType: 'bottom',
    defaultScrimOpacity: 0.90,
    defaultScrimColor: '#070B0E',
    defaultShadowStrength: 0.78,
    defaultAlign: 'left',
    placementBias: 'Lower third editorial anchor with open upper subject headroom',
    visualRules: 'Preserve subject faces and upper focal points; ground lower text with subtle dark gradient.',
    typographyNotes: 'Mix bold serif headline with *Caveat* script highlight words in warm amber.',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'style-ref-cinema-condensed',
    name: 'Cinema Condensed',
    role: 'both',
    creatorHandle: '@framestory',
    tagline: 'Tall uppercase Oswald headlines paired with clean sans body and cyan highlights',
    headlineFont: 'Oswald',
    accentFont: 'Caveat',
    bodyFont: 'Inter',
    headlineWeight: 700,
    headlineTransform: 'uppercase',
    headlineLetterSpacing: 0.03,
    headlineSizeRatio: 1.05,
    bodySizeRatio: 1,
    primaryColor: '#FFFFFF',
    accentColor: '#2BB3C0',
    secondaryColor: '#CBD5E1',
    defaultScrimType: 'vignette',
    defaultScrimOpacity: 0.78,
    defaultScrimColor: '#060A0D',
    defaultShadowStrength: 0.65,
    defaultAlign: 'left',
    placementBias: 'Bottom-left bold hook column',
    visualRules: 'Keep dramatic contrast and edge vignette for 35mm docu-frame mood.',
    typographyNotes: 'Uppercase Oswald condensed hooks with tight 1.05 line-height.',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'style-ref-paper-minimal',
    name: 'Gallery Paper White',
    role: 'both',
    creatorHandle: '@editorialstudio',
    tagline: 'Bright mid-fade white paper gradient with crisp ink serif typography',
    headlineFont: 'Fraunces',
    accentFont: 'Playfair Display',
    bodyFont: 'Plus Jakarta Sans',
    headlineWeight: 700,
    headlineTransform: 'none',
    headlineLetterSpacing: -0.02,
    headlineSizeRatio: 0.96,
    bodySizeRatio: 1,
    primaryColor: '#0F172A',
    accentColor: '#C2410C',
    secondaryColor: '#334155',
    defaultScrimType: 'mid-fade-bottom',
    defaultScrimOpacity: 0.96,
    defaultScrimColor: '#FFFFFF',
    defaultShadowStrength: 0.04,
    defaultAlign: 'left',
    placementBias: 'Bottom half white canvas below crisp upper photo',
    visualRules: 'Keep drop shadow subtle on bright white scrim surfaces.',
    typographyNotes: 'Dark ink typography with burnt terracotta italic emphasis.',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'style-ref-founder-blueprint',
    name: 'Founder Blueprint',
    role: 'font',
    creatorHandle: '@buildnotes',
    tagline: 'Geometric Space Grotesk headlines with JetBrains Mono badges & frosted cards',
    headlineFont: 'Space Grotesk',
    accentFont: 'JetBrains Mono',
    bodyFont: 'DM Sans',
    headlineWeight: 700,
    headlineTransform: 'none',
    headlineLetterSpacing: -0.02,
    headlineSizeRatio: 0.95,
    bodySizeRatio: 1,
    primaryColor: '#F1F5F9',
    accentColor: '#38BDF8',
    secondaryColor: '#94A3B8',
    defaultScrimType: 'full',
    defaultScrimOpacity: 0.68,
    defaultScrimColor: '#06101B',
    defaultShadowStrength: 0.48,
    defaultAlign: 'left',
    placementBias: 'Balanced mid-canvas card stack',
    visualRules: 'Clean technical clarity and structured visual hierarchy.',
    typographyNotes: 'Pair geometric headings with mono callout chips.',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

// ============================================================================
// COLOR, DIMENSION & TEXT PARSING HELPERS
// ============================================================================

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r, g, b };
    }
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r, g, b };
    }
  }
  return { r: 7, g: 11, b: 14 };
}

export function computeRelativeLuminance(r: number, g: number, b: number): number {
  const linearize = (channel: number) => {
    const c = Math.max(0, Math.min(255, channel)) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const rl = linearize(r);
  const gl = linearize(g);
  const bl = linearize(b);
  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
}

export function getExportDimensions(aspectRatio: CarouselAspectRatio): {
  width: number;
  height: number;
  label: string;
} {
  if (aspectRatio === '3:4') {
    return { width: 1080, height: 1440, label: '1080×1440 (3:4)' };
  }
  if (aspectRatio === '16:9') {
    return { width: 1920, height: 1080, label: '1920×1080 (16:9)' };
  }
  return { width: 1080, height: 1350, label: '1080×1350 (4:5)' };
}

export function getTypographyCanvasScale(aspectRatio: CarouselAspectRatio): number {
  if (aspectRatio === '16:9') return 1.15;
  return 1;
}

export function parseAccentTextSegments(
  text: string
): Array<{ text: string; accent: boolean }> {
  const source = String(text ?? '');
  if (!source.includes('*')) {
    return source.length > 0 ? [{ text: source, accent: false }] : [];
  }

  const segments: Array<{ text: string; accent: boolean }> = [];
  const regex = /\*([^*]+)\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: source.slice(lastIndex, match.index), accent: false });
    }
    segments.push({ text: match[1], accent: true });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < source.length) {
    segments.push({ text: source.slice(lastIndex), accent: false });
  }

  return segments;
}

// ============================================================================
// TRANSITIONS & SLIDE REORDERING
// ============================================================================

const VALID_TRANSITIONS = new Set<CarouselSlideTransition>([
  'none',
  'slide',
  'fade',
  'zoom',
  'blur-dissolve',
]);

export function isValidCarouselTransition(val: unknown): val is CarouselSlideTransition {
  return typeof val === 'string' && VALID_TRANSITIONS.has(val as CarouselSlideTransition);
}

export function resolveSlideTransition(
  slideTransition: unknown,
  deckTransition: unknown
): CarouselSlideTransition {
  if (isValidCarouselTransition(slideTransition)) return slideTransition;
  if (isValidCarouselTransition(deckTransition)) return deckTransition;
  return 'slide';
}

export function deriveSlideOrder<T extends { id: string }>(slides: readonly T[]): string[] {
  return slides.map((s) => s.id);
}

export function applySlideOrder<T extends { id: string; slideNumber?: number }>(
  slides: readonly T[],
  slideOrder?: readonly string[] | null
): T[] {
  if (!slideOrder || slideOrder.length === 0) {
    return slides.map((s, idx) => ({ ...s, slideNumber: idx + 1 }));
  }

  const byId = new Map<string, T>();
  for (const s of slides) {
    byId.set(s.id, s);
  }

  const ordered: T[] = [];
  const seen = new Set<string>();
  for (const id of slideOrder) {
    const match = byId.get(id);
    if (match && !seen.has(id)) {
      ordered.push(match);
      seen.add(id);
    }
  }
  for (const s of slides) {
    if (!seen.has(s.id)) {
      ordered.push(s);
      seen.add(s.id);
    }
  }

  return ordered.map((s, idx) => ({
    ...s,
    slideNumber: idx + 1,
  }));
}

export function reorderCarouselSlides<T extends { id: string; slideNumber?: number }>(
  slides: readonly T[],
  fromIdx: number,
  toIdx: number
): T[] {
  if (
    fromIdx < 0 ||
    fromIdx >= slides.length ||
    toIdx < 0 ||
    toIdx >= slides.length ||
    fromIdx === toIdx
  ) {
    return slides.map((s, idx) => ({ ...s, slideNumber: idx + 1 }));
  }

  const next = [...slides];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next.map((s, idx) => ({
    ...s,
    slideNumber: idx + 1,
  }));
}

export function reorderDeckWithSlideOrder<T extends { id: string; slideNumber?: number }>(
  slides: readonly T[],
  fromIdx: number,
  toIdx: number
): { slides: T[]; slideOrder: string[]; movedSlideId: string | null } {
  const reordered = reorderCarouselSlides(slides, fromIdx, toIdx);
  const movedSlideId =
    fromIdx >= 0 && fromIdx < slides.length && toIdx >= 0 && toIdx < slides.length
      ? reordered[toIdx]?.id ?? null
      : null;
  return {
    slides: reordered,
    slideOrder: deriveSlideOrder(reordered),
    movedSlideId,
  };
}

export function resolveActiveIndexAfterReorder(
  activeIdx: number,
  fromIdx: number,
  toIdx: number
): number {
  if (fromIdx === toIdx) return activeIdx;
  if (activeIdx === fromIdx) return toIdx;
  if (fromIdx < toIdx && activeIdx > fromIdx && activeIdx <= toIdx) {
    return activeIdx - 1;
  }
  if (fromIdx > toIdx && activeIdx >= toIdx && activeIdx < fromIdx) {
    return activeIdx + 1;
  }
  return activeIdx;
}

export function haveCarouselSlideOrderChanged<T extends { id: string }>(
  prevSlides: readonly T[] | undefined | null,
  nextSlides: readonly T[]
): boolean {
  if (!prevSlides || prevSlides.length !== nextSlides.length) return true;
  for (let i = 0; i < prevSlides.length; i++) {
    if (prevSlides[i]?.id !== nextSlides[i]?.id) return true;
  }
  return false;
}

// ============================================================================
// SLIDE DESIGN DEFAULTS & SANITIZATION (ZERO UNDEFINED PROPERTIES!)
// ============================================================================

const VALID_SCRIM_TYPES = new Set<CarouselScrimType>([
  'none',
  'bottom',
  'top',
  'vignette',
  'full',
  'mid-fade-bottom',
  'mid-fade-top',
  'mid-split-bottom',
]);
const VALID_ALIGN = new Set<CarouselTextAlign>(['left', 'center', 'right']);
const VALID_BACKDROP = new Set<CarouselTextBackdrop>(['none', 'frost', 'solid']);
const VALID_TEXT_EFFECT = new Set<CarouselTextEffect>([
  'none',
  'highlight-bar',
  'hard-shadow',
  'soft-glow',
  'outline',
]);
const VALID_TEXT_TRANSFORM = new Set<CarouselTextTransform>(['none', 'uppercase', 'lowercase']);
const VALID_FRAME_STYLE = new Set<CarouselFrameStyle>([
  'none',
  'hairline',
  'editorial-mat',
  'cinema-bars',
]);
const VALID_OVERLAY_DIRECTION = new Set<CarouselOverlayDirection>([
  'bottom',
  'top',
  'left',
  'right',
  'center',
]);
const VALID_DISPLACEMENT_PRESET = new Set<CarouselDisplacementWavePreset>([
  'none',
  'curved',
  'ripple',
  'glitch',
  'wavy',
  'liquid',
]);
const VALID_BADGE_CORNERS = new Set<CarouselBadgeCorner>([
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
]);
const VALID_BADGE_KINDS = new Set<CarouselBadgeKind>([
  'exif-pill',
  'progress-dots',
  'progress-counter',
  'swipe-arrow',
  'before-after',
]);

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function cleanOptionalHex(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeTextLayer(
  raw: Partial<CarouselTextLayer> | undefined | null,
  fallback: CarouselTextLayer
): CarouselTextLayer {
  const role: CarouselTextLayer['role'] =
    raw?.role === 'headline' ||
    raw?.role === 'body' ||
    raw?.role === 'kicker' ||
    raw?.role === 'custom'
      ? raw.role
      : fallback.role;

  const textEffect =
    raw?.textEffect && VALID_TEXT_EFFECT.has(raw.textEffect)
      ? raw.textEffect
      : fallback.textEffect;

  const effectColor = cleanOptionalHex(raw?.effectColor) ?? fallback.effectColor;
  const effectStrength =
    typeof raw?.effectStrength === 'number' && Number.isFinite(raw.effectStrength)
      ? clampNum(raw.effectStrength, 0.75, 0.1, 1)
      : fallback.effectStrength;

  return {
    id: typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : fallback.id,
    role,
    text: typeof raw?.text === 'string' ? raw.text : fallback.text,
    x: clampNum(raw?.x, fallback.x, 2, 98),
    y: clampNum(raw?.y, fallback.y, 2, 98),
    maxWidth: clampNum(raw?.maxWidth, fallback.maxWidth, 15, 96),
    fontFamily:
      typeof raw?.fontFamily === 'string' && raw.fontFamily.trim()
        ? raw.fontFamily.trim()
        : fallback.fontFamily,
    accentFontFamily:
      typeof raw?.accentFontFamily === 'string' && raw.accentFontFamily.trim()
        ? raw.accentFontFamily.trim()
        : fallback.accentFontFamily,
    fontSize: Math.round(clampNum(raw?.fontSize, fallback.fontSize, 14, 180)),
    fontWeight: Math.round(clampNum(raw?.fontWeight, fallback.fontWeight, 300, 900)),
    lineHeight: Number(clampNum(raw?.lineHeight, fallback.lineHeight, 0.8, 2.4).toFixed(2)),
    letterSpacing: Number(
      clampNum(raw?.letterSpacing, fallback.letterSpacing, -0.1, 0.5).toFixed(3)
    ),
    align: raw?.align && VALID_ALIGN.has(raw.align) ? raw.align : fallback.align,
    textTransform:
      raw?.textTransform && VALID_TEXT_TRANSFORM.has(raw.textTransform)
        ? raw.textTransform
        : fallback.textTransform,
    italic: typeof raw?.italic === 'boolean' ? raw.italic : fallback.italic,
    color: cleanOptionalHex(raw?.color) ?? fallback.color,
    accentColor: cleanOptionalHex(raw?.accentColor) ?? fallback.accentColor,
    shadowStrength: Number(clampNum(raw?.shadowStrength, fallback.shadowStrength, 0, 1).toFixed(2)),
    backdrop:
      raw?.backdrop && VALID_BACKDROP.has(raw.backdrop) ? raw.backdrop : fallback.backdrop,
    backdropColor: cleanOptionalHex(raw?.backdropColor) ?? fallback.backdropColor,
    ...(textEffect ? { textEffect } : {}),
    ...(effectColor ? { effectColor } : {}),
    ...(effectStrength !== undefined ? { effectStrength } : {}),
    rotation: Number(clampNum(raw?.rotation, fallback.rotation, -45, 45).toFixed(1)),
  };
}

export function buildDefaultSlideDesign(
  slide: {
    headline?: string;
    bodyCopy?: string;
    role?: string;
    slideNumber?: number;
  },
  preset: CarouselStyleReference = BUILT_IN_CAROUSEL_STYLE_REFS[0],
  slideIndex = 0,
  _totalSlides = 7,
  aspectRatio: CarouselAspectRatio = '4:5'
): CarouselSlideDesign {
  const num = slide.slideNumber ?? slideIndex + 1;
  const isCover = slideIndex === 0;
  const isWide = aspectRatio === '16:9';

  const headlineFontSize = Math.round(
    (isCover ? 76 : 62) * (preset.headlineSizeRatio || 1) * (isWide ? 0.84 : 1)
  );
  const bodyFontSize = Math.round(
    (isCover ? 32 : 30) * (preset.bodySizeRatio || 1) * (isWide ? 0.86 : 1)
  );

  const headlineLayer: CarouselTextLayer = {
    id: `layer-headline-${num}`,
    role: 'headline',
    text: (slide.headline || `Slide ${num}`).trim(),
    x: 50,
    y: isCover ? (isWide ? 66 : 68) : isWide ? 36 : 38,
    maxWidth: 84,
    fontFamily: preset.headlineFont,
    accentFontFamily: preset.accentFont,
    fontSize: headlineFontSize,
    fontWeight: preset.headlineWeight,
    lineHeight: 1.08,
    letterSpacing: preset.headlineLetterSpacing,
    align: preset.defaultAlign,
    textTransform: preset.headlineTransform,
    italic: false,
    color: preset.primaryColor,
    accentColor: preset.accentColor,
    shadowStrength: preset.defaultShadowStrength,
    backdrop: 'none',
    backdropColor: '#0B1116',
    rotation: 0,
  };

  const bodyLayer: CarouselTextLayer = {
    id: `layer-body-${num}`,
    role: 'body',
    text: (slide.bodyCopy || '').trim(),
    x: 50,
    y: isCover ? (isWide ? 84 : 83) : isWide ? 66 : 64,
    maxWidth: 82,
    fontFamily: preset.bodyFont,
    accentFontFamily: preset.accentFont,
    fontSize: bodyFontSize,
    fontWeight: 500,
    lineHeight: 1.42,
    letterSpacing: 0,
    align: preset.defaultAlign,
    textTransform: 'none',
    italic: false,
    color: preset.secondaryColor,
    accentColor: preset.accentColor,
    shadowStrength: Math.max(0.2, preset.defaultShadowStrength * 0.75),
    backdrop: 'none',
    backdropColor: '#0B1116',
    rotation: 0,
  };

  return {
    scrim: {
      type: preset.defaultScrimType,
      opacity: preset.defaultScrimOpacity,
      color: preset.defaultScrimColor,
    },
    protectedZones: [],
    textLayers: [headlineLayer, bodyLayer],
    photoPanX: 0,
    photoPanY: 0,
    photoZoom: 1,
  };
}

export function sanitizeSlideDesign(
  raw: Partial<CarouselSlideDesign> | undefined | null,
  fallbackSlide: {
    headline?: string;
    bodyCopy?: string;
    role?: string;
    slideNumber?: number;
  },
  slideIndex = 0,
  totalSlides = 7
): CarouselSlideDesign {
  const base = buildDefaultSlideDesign(
    fallbackSlide,
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    slideIndex,
    totalSlides,
    '4:5'
  );

  if (!raw || typeof raw !== 'object') {
    return base;
  }

  const scrimType =
    raw.scrim?.type && VALID_SCRIM_TYPES.has(raw.scrim.type)
      ? raw.scrim.type
      : base.scrim.type;
  const scrimOpacity = Number(clampNum(raw.scrim?.opacity, base.scrim.opacity, 0, 1).toFixed(2));
  const scrimColor = cleanOptionalHex(raw.scrim?.color) ?? base.scrim.color;

  const rawZones = Array.isArray(raw.protectedZones) ? raw.protectedZones : [];
  const protectedZones: CarouselProtectedZone[] = rawZones
    .filter((z): z is CarouselProtectedZone => Boolean(z && typeof z === 'object'))
    .slice(0, 10)
    .map((z, idx) => ({
      x: clampNum(z.x, 50, 0, 100),
      y: clampNum(z.y, 50, 0, 100),
      w: clampNum(z.w, 20, 4, 100),
      h: clampNum(z.h, 20, 4, 100),
      label: typeof z.label === 'string' && z.label.trim() ? z.label.trim() : `Zone ${idx + 1}`,
    }));

  const rawLayers = Array.isArray(raw.textLayers) && raw.textLayers.length > 0
    ? raw.textLayers
    : base.textLayers;

  const textLayers: CarouselTextLayer[] = rawLayers
    .filter((l): l is CarouselTextLayer => Boolean(l && typeof l === 'object'))
    .slice(0, 12)
    .map((layer, idx) => {
      const fb = base.textLayers[idx] ?? base.textLayers[0];
      return sanitizeTextLayer(layer, {
        ...fb,
        id: layer.id || `layer-${slideIndex + 1}-${idx + 1}`,
      });
    });

  const backgroundColor = cleanOptionalHex(raw.backgroundColor);
  const photoId = typeof raw.photoId === 'string' && raw.photoId.trim() ? raw.photoId.trim() : undefined;
  const photoName =
    typeof raw.photoName === 'string' && raw.photoName.trim() ? raw.photoName.trim() : undefined;

  let panoramic: CarouselPanoramicSlice | undefined;
  if (raw.panoramic && typeof raw.panoramic === 'object' && raw.panoramic.groupId) {
    const spanCount: 2 | 3 = raw.panoramic.spanCount === 3 ? 3 : 2;
    const sliceIndex = Math.max(0, Math.min(spanCount - 1, Math.floor(raw.panoramic.sliceIndex || 0)));
    panoramic = {
      groupId: String(raw.panoramic.groupId),
      spanCount,
      sliceIndex,
    };
  }

  let overlayEffects: CarouselOverlayEffects | undefined;
  if (raw.overlayEffects && typeof raw.overlayEffects === 'object') {
    const direction = VALID_OVERLAY_DIRECTION.has(raw.overlayEffects.direction)
      ? raw.overlayEffects.direction
      : 'bottom';
    const displacementPreset = VALID_DISPLACEMENT_PRESET.has(raw.overlayEffects.displacementPreset)
      ? raw.overlayEffects.displacementPreset
      : 'none';
    overlayEffects = {
      direction,
      stretchX: Math.round(clampNum(raw.overlayEffects.stretchX, 100, 25, 200)),
      stretchY: Math.round(clampNum(raw.overlayEffects.stretchY, 100, 25, 200)),
      curveDepth: Math.round(clampNum(raw.overlayEffects.curveDepth, 0, 0, 100)),
      displacementPreset,
      displacementIntensity: Math.round(
        clampNum(raw.overlayEffects.displacementIntensity, 0, 0, 100)
      ),
    };
  }

  let imageAdjustments: CarouselImageAdjustments | undefined;
  if (raw.imageAdjustments && typeof raw.imageAdjustments === 'object') {
    imageAdjustments = {
      brightness: Math.round(clampNum(raw.imageAdjustments.brightness, 100, 50, 150)),
      contrast: Math.round(clampNum(raw.imageAdjustments.contrast, 100, 50, 150)),
      saturation: Math.round(clampNum(raw.imageAdjustments.saturation, 100, 0, 180)),
      blur: Number(clampNum(raw.imageAdjustments.blur, 0, 0, 12).toFixed(1)),
    };
  }

  const filmGrain =
    typeof raw.filmGrain === 'number' && Number.isFinite(raw.filmGrain)
      ? Number(clampNum(raw.filmGrain, 0, 0, 0.35).toFixed(3))
      : undefined;

  const frameStyle =
    raw.frameStyle && VALID_FRAME_STYLE.has(raw.frameStyle) ? raw.frameStyle : undefined;

  let badges: CarouselSlideBadge[] | undefined;
  if (Array.isArray(raw.badges) && raw.badges.length > 0) {
    const cleanBadges: CarouselSlideBadge[] = raw.badges
      .filter((b): b is CarouselSlideBadge => Boolean(b && typeof b === 'object'))
      .slice(0, 4)
      .map((b, idx) => ({
        id: typeof b.id === 'string' && b.id.trim() ? b.id.trim() : `badge-${idx + 1}`,
        kind: VALID_BADGE_KINDS.has(b.kind) ? b.kind : 'exif-pill',
        label: typeof b.label === 'string' ? b.label : '',
        corner: VALID_BADGE_CORNERS.has(b.corner) ? b.corner : 'top-left',
        accentColor: cleanOptionalHex(b.accentColor) ?? '#38bdf8',
      }));
    if (cleanBadges.length > 0) {
      badges = cleanBadges;
    }
  }

  const appliedPresetId =
    typeof raw.appliedPresetId === 'string' && raw.appliedPresetId.trim()
      ? raw.appliedPresetId.trim()
      : undefined;

  const aiReasoning =
    typeof raw.aiReasoning === 'string' && raw.aiReasoning.trim()
      ? raw.aiReasoning.trim()
      : undefined;

  let aiSnapshot: CarouselSlideDesign['aiSnapshot'] | undefined;
  if (raw.aiSnapshot && typeof raw.aiSnapshot === 'object' && Array.isArray(raw.aiSnapshot.textLayers)) {
    const snapLayers = raw.aiSnapshot.textLayers
      .filter((l): l is CarouselTextLayer => Boolean(l && typeof l === 'object'))
      .slice(0, 12)
      .map((layer, idx) => sanitizeTextLayer(layer, textLayers[idx] ?? base.textLayers[0]));
    aiSnapshot = {
      scrim: {
        type:
          raw.aiSnapshot.scrim?.type && VALID_SCRIM_TYPES.has(raw.aiSnapshot.scrim.type)
            ? raw.aiSnapshot.scrim.type
            : scrimType,
        opacity: Number(clampNum(raw.aiSnapshot.scrim?.opacity, scrimOpacity, 0, 1).toFixed(2)),
        color: cleanOptionalHex(raw.aiSnapshot.scrim?.color) ?? scrimColor,
      },
      textLayers: snapLayers,
    };
  }

  return {
    ...(backgroundColor ? { backgroundColor } : {}),
    scrim: {
      type: scrimType,
      opacity: scrimOpacity,
      color: scrimColor,
    },
    protectedZones,
    textLayers,
    ...(photoId ? { photoId } : {}),
    ...(photoName ? { photoName } : {}),
    photoPanX: Number(clampNum(raw.photoPanX, 0, -50, 50).toFixed(1)),
    photoPanY: Number(clampNum(raw.photoPanY, 0, -50, 50).toFixed(1)),
    photoZoom: Number(clampNum(raw.photoZoom, 1, 1, 2).toFixed(2)),
    ...(panoramic ? { panoramic } : {}),
    ...(overlayEffects ? { overlayEffects } : {}),
    ...(imageAdjustments ? { imageAdjustments } : {}),
    ...(filmGrain !== undefined ? { filmGrain } : {}),
    ...(frameStyle ? { frameStyle } : {}),
    ...(badges ? { badges } : {}),
    ...(appliedPresetId ? { appliedPresetId } : {}),
    ...(aiReasoning ? { aiReasoning } : {}),
    ...(aiSnapshot ? { aiSnapshot } : {}),
  };
}

// ============================================================================
// BRAND PALETTES, PRESETS, CONTRAST & FONT APPLICATION
// ============================================================================

export function buildBrandPaletteFromStyleDNA(styleDNA?: StyleDNA | null): {
  profileName: string;
  presets: StyleDnaBrandPalettePreset[];
} {
  const profileName = styleDNA?.name?.trim() || 'Darkroom Cinema';
  const combined = `${profileName} ${styleDNA?.voiceTone || ''} ${styleDNA?.pacingFormula || ''} ${styleDNA?.visualSignature || ''}`.toLowerCase();

  let primaryAccent = '#38bdf8';
  let secondaryAccent = '#2BB3C0';
  let headlineFont = 'Playfair Display';
  let accentFont = 'Caveat';
  let bodyFont = 'DM Sans';

  if (combined.includes('tech') || combined.includes('blueprint') || combined.includes('founder') || combined.includes('saas')) {
    primaryAccent = '#38BDF8';
    secondaryAccent = '#2BB3C0';
    headlineFont = 'Space Grotesk';
    accentFont = 'JetBrains Mono';
    bodyFont = 'Inter';
  } else if (combined.includes('bold') || combined.includes('punch') || combined.includes('gym') || combined.includes('sport')) {
    primaryAccent = '#38bdf8';
    secondaryAccent = '#FACC15';
    headlineFont = 'Oswald';
    accentFont = 'Caveat';
    bodyFont = 'DM Sans';
  } else if (combined.includes('warm') || combined.includes('minimal') || combined.includes('story')) {
    primaryAccent = '#38bdf8';
    secondaryAccent = '#34D399';
    headlineFont = 'Fraunces';
    accentFont = 'Caveat';
    bodyFont = 'Plus Jakarta Sans';
  }

  return {
    profileName,
    presets: [
      {
        id: 'brand-dna-dark',
        label: 'Brand Dark',
        primaryText: '#F8FAFC',
        secondaryText: '#CBD5E1',
        accentText: primaryAccent,
        scrimColor: '#070B0E',
        scrimOpacity: 0.74,
        scrimType: 'bottom',
        backgroundColor: '#070B0E',
        headlineFont,
        accentFont,
        bodyFont,
      },
      {
        id: 'brand-dna-accent',
        label: 'Brand Signal',
        primaryText: '#FFFFFF',
        secondaryText: '#D7E2E7',
        accentText: secondaryAccent,
        scrimColor: '#091218',
        scrimOpacity: 0.72,
        scrimType: 'vignette',
        backgroundColor: '#091218',
        headlineFont,
        accentFont,
        bodyFont,
      },
      {
        id: 'brand-dna-light',
        label: 'Brand Paper',
        primaryText: '#0F172A',
        secondaryText: '#334155',
        accentText: primaryAccent === '#FACC15' ? '#C2410C' : primaryAccent,
        scrimColor: '#FFFFFF',
        scrimOpacity: 0.96,
        scrimType: 'mid-fade-bottom',
        backgroundColor: '#FFFFFF',
        headlineFont,
        accentFont,
        bodyFont,
      },
    ],
  };
}

export function applyBrandPalettePresetToDesign(
  design: CarouselSlideDesign,
  preset: StyleDnaBrandPalettePreset,
  applyFonts = false
): CarouselSlideDesign {
  const { r, g, b } = hexToRgb(preset.scrimColor);
  const isLightSurface = computeRelativeLuminance(r, g, b) > 0.5;

  return {
    ...design,
    ...(preset.backgroundColor ? { backgroundColor: preset.backgroundColor } : {}),
    scrim: {
      type: preset.scrimType ?? design.scrim.type,
      color: preset.scrimColor,
      opacity: preset.scrimOpacity,
    },
    appliedPresetId: preset.id,
    textLayers: design.textLayers.map((layer) => {
      const nextColor = layer.role === 'headline' ? preset.primaryText : preset.secondaryText;
      return {
        ...layer,
        ...(applyFonts && preset.headlineFont && layer.role === 'headline'
          ? { fontFamily: preset.headlineFont }
          : {}),
        ...(applyFonts && preset.bodyFont && layer.role !== 'headline'
          ? { fontFamily: preset.bodyFont }
          : {}),
        ...(applyFonts && preset.accentFont ? { accentFontFamily: preset.accentFont } : {}),
        color: nextColor,
        accentColor: preset.accentText,
        shadowStrength: isLightSurface ? 0.04 : Math.max(0.45, layer.shadowStrength),
        ...(layer.textEffect && layer.textEffect !== 'none'
          ? {
              effectColor: resolveSmartTextEffectColor(
                { color: nextColor, accentColor: preset.accentText },
                layer.textEffect,
                preset.scrimColor,
                true
              ),
            }
          : {}),
      };
    }),
  };
}

export function applyColorPaletteToDesign(
  design: CarouselSlideDesign,
  pal: CarouselColorPalette
): CarouselSlideDesign {
  const { r, g, b } = hexToRgb(pal.scrimColor);
  const isLightSurface = computeRelativeLuminance(r, g, b) > 0.5;

  return {
    ...design,
    ...(pal.backgroundColor ? { backgroundColor: pal.backgroundColor } : {}),
    scrim: {
      type:
        pal.scrimType ??
        (design.scrim.type === 'none' ? (isLightSurface ? 'mid-fade-bottom' : 'bottom') : design.scrim.type),
      color: pal.scrimColor,
      opacity: pal.scrimOpacity,
    },
    appliedPresetId: pal.id,
    textLayers: design.textLayers.map((layer) => {
      const nextColor = layer.role === 'headline' ? pal.primaryText : pal.secondaryText;
      return {
        ...layer,
        color: nextColor,
        accentColor: pal.accentText,
        ...(pal.backdropColor ? { backdropColor: pal.backdropColor } : {}),
        shadowStrength: isLightSurface ? 0.04 : Math.max(0.42, layer.shadowStrength),
        ...(layer.textEffect && layer.textEffect !== 'none'
          ? {
              effectColor: resolveSmartTextEffectColor(
                { color: nextColor, accentColor: pal.accentText },
                layer.textEffect,
                pal.scrimColor,
                true
              ),
            }
          : {}),
      };
    }),
  };
}

export function applyFontCombinationToDesign(
  design: CarouselSlideDesign,
  combo: CarouselFontCombination,
  opts?: { applyColors?: boolean; applyEffect?: boolean }
): CarouselSlideDesign {
  const applyColors = opts?.applyColors ?? true;
  const applyEffect = opts?.applyEffect ?? true;
  const pal = applyColors
    ? CAROUSEL_COLOR_PALETTES.find((p) => p.id === combo.paletteId) ?? CAROUSEL_COLOR_PALETTES[0]
    : null;

  const baseDesign = pal ? applyColorPaletteToDesign(design, pal) : { ...design };
  const surfaceHex = baseDesign.scrim.color || baseDesign.backgroundColor || '#070B0E';

  return {
    ...baseDesign,
    appliedPresetId: combo.id,
    textLayers: baseDesign.textLayers.map((layer) => {
      const isHeadline = layer.role === 'headline';
      const nextEffect =
        applyEffect && isHeadline
          ? combo.textEffect ?? 'none'
          : layer.textEffect;
      const updated: CarouselTextLayer = {
        ...layer,
        fontFamily: isHeadline ? combo.headlineFont : combo.bodyFont,
        accentFontFamily: combo.accentFont,
        ...(isHeadline && combo.headlineWeight ? { fontWeight: combo.headlineWeight } : {}),
        ...(isHeadline && combo.headlineTransform
          ? { textTransform: combo.headlineTransform }
          : {}),
        ...(isHeadline && combo.letterSpacing !== undefined
          ? { letterSpacing: combo.letterSpacing }
          : {}),
        ...(isHeadline && combo.italic !== undefined ? { italic: combo.italic } : {}),
      };
      if (applyEffect && isHeadline) {
        if (nextEffect && nextEffect !== 'none') {
          return {
            ...updated,
            textEffect: nextEffect,
            effectColor: resolveSmartTextEffectColor(updated, nextEffect, surfaceHex, true),
            effectStrength: updated.effectStrength ?? 0.78,
          };
        }
        const { textEffect: _te, effectColor: _ec, effectStrength: _es, ...stripped } = updated;
        return stripped;
      }
      return updated;
    }),
  };
}

export function applyStylePresetToSlideDesign(
  design: CarouselSlideDesign,
  fontRef: CarouselStyleReference | null,
  visualRef: CarouselStyleReference | null
): CarouselSlideDesign {
  let next: CarouselSlideDesign = { ...design };

  if (visualRef) {
    const { r, g, b } = hexToRgb(visualRef.defaultScrimColor);
    const isLightSurface = computeRelativeLuminance(r, g, b) > 0.5;
    next = {
      ...next,
      scrim: {
        type: visualRef.defaultScrimType,
        opacity: visualRef.defaultScrimOpacity,
        color: visualRef.defaultScrimColor,
      },
      appliedPresetId: visualRef.id,
      textLayers: next.textLayers.map((layer) => ({
        ...layer,
        color: layer.role === 'headline' ? visualRef.primaryColor : visualRef.secondaryColor,
        accentColor: visualRef.accentColor,
        shadowStrength: isLightSurface ? 0.04 : visualRef.defaultShadowStrength,
      })),
    };
  }

  if (fontRef) {
    next = {
      ...next,
      appliedPresetId: fontRef.id,
      textLayers: next.textLayers.map((layer) => {
        const isHeadline = layer.role === 'headline';
        return {
          ...layer,
          fontFamily: isHeadline ? fontRef.headlineFont : fontRef.bodyFont,
          accentFontFamily: fontRef.accentFont,
          ...(isHeadline
            ? {
                fontWeight: fontRef.headlineWeight,
                textTransform: fontRef.headlineTransform,
                letterSpacing: fontRef.headlineLetterSpacing,
                align: fontRef.defaultAlign,
              }
            : {
                align: fontRef.defaultAlign,
              }),
        };
      }),
    };
  }

  return next;
}

export function applyVisualTemplateToDesign(
  design: CarouselSlideDesign,
  template: CarouselVisualTemplate,
  _aspectRatio: CarouselAspectRatio = '4:5'
): CarouselSlideDesign {
  const { r, g, b } = hexToRgb(template.scrimColor);
  const isLightSurface = computeRelativeLuminance(r, g, b) > 0.5;

  return {
    ...design,
    backgroundColor: template.backgroundColor,
    scrim: {
      type: template.scrimType,
      color: template.scrimColor,
      opacity: template.scrimOpacity,
    },
    ...(template.frameStyle !== undefined ? { frameStyle: template.frameStyle } : {}),
    ...(template.filmGrain !== undefined ? { filmGrain: template.filmGrain } : {}),
    appliedPresetId: template.id,
    textLayers: design.textLayers.map((layer) => {
      const nextColor = layer.role === 'headline' ? template.primaryText : template.secondaryText;
      return {
        ...layer,
        color: nextColor,
        accentColor: template.accentText,
        shadowStrength: isLightSurface ? 0.04 : Math.max(0.42, layer.shadowStrength),
        ...(layer.textEffect && layer.textEffect !== 'none'
          ? {
              effectColor: resolveSmartTextEffectColor(
                { color: nextColor, accentColor: template.accentText },
                layer.textEffect,
                template.scrimColor,
                true
              ),
            }
          : {}),
      };
    }),
  };
}

export function invertSlideDesignContrast(
  design: CarouselSlideDesign
): CarouselSlideDesign {
  const scrimRgb = hexToRgb(design.scrim.color || design.backgroundColor || '#070B0E');
  const isCurrentlyDark = computeRelativeLuminance(scrimRgb.r, scrimRgb.g, scrimRgb.b) < 0.45;

  const nextScrimColor = isCurrentlyDark ? '#FFFFFF' : '#070B0E';
  const nextBg = isCurrentlyDark ? '#FFFFFF' : '#070B0E';
  const nextHeadline = isCurrentlyDark ? '#0F172A' : '#F8FAFC';
  const nextBody = isCurrentlyDark ? '#334155' : '#CBD5E1';
  const nextAccent = isCurrentlyDark ? '#C2410C' : '#38bdf8';
  const nextScrimType: CarouselScrimType = isCurrentlyDark
    ? design.scrim.type === 'top' || design.scrim.type === 'mid-fade-top'
      ? 'mid-fade-top'
      : 'mid-fade-bottom'
    : design.scrim.type === 'top' || design.scrim.type === 'mid-fade-top'
      ? 'top'
      : 'bottom';

  return {
    ...design,
    backgroundColor: nextBg,
    scrim: {
      type: nextScrimType,
      color: nextScrimColor,
      opacity: isCurrentlyDark ? 0.96 : 0.76,
    },
    textLayers: design.textLayers.map((layer) => ({
      ...layer,
      color: layer.role === 'headline' ? nextHeadline : nextBody,
      accentColor: nextAccent,
      shadowStrength: isCurrentlyDark ? 0.04 : 0.55,
      backdropColor: isCurrentlyDark ? '#E2E8F0' : '#0B1218',
    })),
  };
}

// ============================================================================
// TEXT EFFECTS & READABILITY EVALUATION
// ============================================================================

export function resolveSmartTextEffectColor(
  layer: Pick<CarouselTextLayer, 'color' | 'accentColor' | 'effectColor'>,
  effect: CarouselTextEffect,
  surfaceHex: string,
  forceAuto = false
): string {
  if (!forceAuto && layer.effectColor && /^#[0-9a-fA-F]{3,8}$/.test(layer.effectColor.trim())) {
    return layer.effectColor.trim();
  }

  const textRgb = hexToRgb(layer.color);
  const textLum = computeRelativeLuminance(textRgb.r, textRgb.g, textRgb.b);
  const surfaceRgb = hexToRgb(surfaceHex || '#070B0E');
  const surfaceLum = computeRelativeLuminance(surfaceRgb.r, surfaceRgb.g, surfaceRgb.b);

  if (effect === 'highlight-bar') {
    if (layer.accentColor && layer.accentColor.toLowerCase() !== layer.color.toLowerCase()) {
      const accRgb = hexToRgb(layer.accentColor);
      const accLum = computeRelativeLuminance(accRgb.r, accRgb.g, accRgb.b);
      if (Math.abs(accLum - textLum) >= 0.16) {
        return layer.accentColor;
      }
    }
    return textLum > 0.5 ? '#0B1218' : '#FDE047';
  }

  if (effect === 'soft-glow') {
    return layer.accentColor || (surfaceLum > 0.45 ? '#0EA5E9' : '#38bdf8');
  }

  // hard-shadow & outline need opposite luminance to text for separation
  return textLum > 0.5 ? '#070B0E' : '#F8FAFC';
}

export function applyTextEffectPresetToLayer(
  layer: CarouselTextLayer,
  effect: CarouselTextEffect,
  surfaceHex: string
): Partial<CarouselTextLayer> {
  if (effect === 'none') {
    return {
      textEffect: 'none',
      effectStrength: 0.78,
    };
  }
  const color = resolveSmartTextEffectColor(layer, effect, surfaceHex, true);
  return {
    textEffect: effect,
    effectColor: color,
    effectStrength: layer.effectStrength ?? 0.78,
  };
}

export function computeCssTextEffectStyle(
  layer: CarouselTextLayer,
  fontSizePx: number,
  scaleFactor: number,
  surfaceHex: string
): {
  containerStyle: Record<string, string | number>;
  highlightSpanStyle?: Record<string, string | number>;
} {
  const effect = layer.textEffect || 'none';
  const strength = clampNum(layer.effectStrength, 0.75, 0.15, 1);
  const effectHex = resolveSmartTextEffectColor(layer, effect, surfaceHex, false);
  const { r, g, b } = hexToRgb(effectHex);

  if (effect === 'highlight-bar') {
    return {
      containerStyle: {},
      highlightSpanStyle: {
        backgroundColor: `rgba(${r}, ${g}, ${b}, ${Math.min(0.98, 0.84 + strength * 0.14).toFixed(2)})`,
        boxDecorationBreak: 'clone',
        WebkitBoxDecorationBreak: 'clone',
        padding: `${Math.max(2, Math.round(fontSizePx * 0.08))}px ${Math.max(4, Math.round(fontSizePx * 0.2))}px`,
        borderRadius: `${Math.max(3, Math.round(fontSizePx * 0.14))}px`,
      },
    };
  }

  if (effect === 'hard-shadow') {
    const off = Math.max(1.5, Math.round(fontSizePx * (0.045 + strength * 0.055)));
    const half = Math.max(1, Math.round(off * 0.5));
    const col = `rgba(${r}, ${g}, ${b}, 0.98)`;
    return {
      containerStyle: {
        textShadow: `${half}px ${half}px 0px ${col}, ${off}px ${off}px 0px ${col}`,
      },
    };
  }

  if (effect === 'soft-glow') {
    const blur1 = Math.max(4, Math.round((22 + strength * 34) * scaleFactor));
    const blur2 = Math.max(2, Math.round((8 + strength * 14) * scaleFactor));
    return {
      containerStyle: {
        textShadow: `0 0 ${blur1}px rgba(${r}, ${g}, ${b}, ${Math.min(0.95, 0.45 + strength * 0.45).toFixed(2)}), 0 0 ${blur2}px rgba(${r}, ${g}, ${b}, ${Math.min(0.98, 0.65 + strength * 0.3).toFixed(2)})`,
      },
    };
  }

  if (effect === 'outline') {
    const w = Math.max(1.2, Number((fontSizePx * (0.045 + strength * 0.035)).toFixed(1)));
    const col = `rgba(${r}, ${g}, ${b}, 0.98)`;
    return {
      containerStyle: {
        WebkitTextStroke: `${w}px ${col}`,
        paintOrder: 'stroke fill',
        textShadow: `0 1px 2px ${col}`,
      },
    };
  }

  if (layer.shadowStrength > 0.02) {
    const blur = Math.max(2, Math.round((12 + layer.shadowStrength * 24) * scaleFactor));
    const offsetY = Math.max(1, Math.round((2 + layer.shadowStrength * 6) * scaleFactor));
    return {
      containerStyle: {
        textShadow: `0 ${offsetY}px ${blur}px rgba(0, 0, 0, ${Math.min(0.92, layer.shadowStrength * 0.88).toFixed(2)})`,
      },
    };
  }

  return { containerStyle: {} };
}

export function evaluateLayerReadability(
  bgLuminance: number,
  textColor: string,
  scrimAlpha: number,
  scrimColor: string,
  backdrop: CarouselTextBackdrop,
  backdropColor: string,
  accentColor?: string
): ReadabilityEvaluation {
  const safeBg = Math.max(0, Math.min(1, Number.isFinite(bgLuminance) ? bgLuminance : 0.25));
  const scrimRgb = hexToRgb(scrimColor || '#070B0E');
  const scrimLum = computeRelativeLuminance(scrimRgb.r, scrimRgb.g, scrimRgb.b);
  const effAlpha = Math.max(0, Math.min(1, Number.isFinite(scrimAlpha) ? scrimAlpha : 0));

  let effectiveBgLum = safeBg * (1 - effAlpha) + scrimLum * effAlpha;

  if (backdrop !== 'none') {
    const bdRgb = hexToRgb(backdropColor || '#0B1116');
    const bdLum = computeRelativeLuminance(bdRgb.r, bdRgb.g, bdRgb.b);
    const bdAlpha = backdrop === 'solid' ? 0.88 : 0.6;
    effectiveBgLum = effectiveBgLum * (1 - bdAlpha) + bdLum * bdAlpha;
  }

  const ratioAgainstBg = (hex: string) => {
    const rgb = hexToRgb(hex);
    const lum = computeRelativeLuminance(rgb.r, rgb.g, rgb.b);
    const lighter = Math.max(lum, effectiveBgLum);
    const darker = Math.min(lum, effectiveBgLum);
    return (lighter + 0.05) / (darker + 0.05);
  };

  const mainRatio = ratioAgainstBg(textColor || '#FFFFFF');
  const accentRatio =
    accentColor && /^#[0-9a-fA-F]{3,8}$/.test(accentColor.trim())
      ? ratioAgainstBg(accentColor)
      : mainRatio;
  const contrastRatio = Number(Math.min(mainRatio, accentRatio).toFixed(2));

  if (contrastRatio >= 4.5) {
    return {
      status: 'high',
      label: `Crisp ${contrastRatio.toFixed(1)}:1`,
      recommendation: 'Passes WCAG AA text readability over this photo region.',
      contrastRatio,
    };
  }

  if (contrastRatio >= 3.0) {
    return {
      status: 'medium',
      label: `Fair ${contrastRatio.toFixed(1)}:1`,
      recommendation: 'Readable for large headlines; consider slightly deeper gradient or frosted pill.',
      contrastRatio,
    };
  }

  return {
    status: 'low',
    label: `Low ${contrastRatio.toFixed(1)}:1`,
    recommendation: 'Text blends with background highlights. Click Auto-Fix to boost contrast.',
    contrastRatio,
  };
}

export function autoTuneLayerVisibility(
  layer: CarouselTextLayer,
  sampledLuminance: number,
  scrim: CarouselSlideDesign['scrim']
): {
  layer: CarouselTextLayer;
  scrim: CarouselSlideDesign['scrim'];
} {
  const txtRgb = hexToRgb(layer.color || '#FFFFFF');
  const txtLum = computeRelativeLuminance(txtRgb.r, txtRgb.g, txtRgb.b);
  const prefersDarkScrim = txtLum >= 0.45;
  const targetScrimColor = prefersDarkScrim ? '#070B0E' : '#FFFFFF';
  const nextScrim: CarouselSlideDesign['scrim'] = {
    type: scrim.type === 'none' ? (prefersDarkScrim ? 'bottom' : 'mid-fade-bottom') : scrim.type,
    color: scrim.type === 'none' ? targetScrimColor : scrim.color,
    opacity: Math.max(scrim.opacity, 0.78),
  };

  let nextLayer: CarouselTextLayer = {
    ...layer,
    shadowStrength: prefersDarkScrim ? Math.max(layer.shadowStrength, 0.7) : layer.shadowStrength,
  };

  const firstCheck = evaluateLayerReadability(
    sampledLuminance,
    nextLayer.color,
    nextScrim.opacity * 0.7,
    nextScrim.color,
    nextLayer.backdrop,
    nextLayer.backdropColor
  );

  if (firstCheck.contrastRatio < 4.5 && nextLayer.backdrop === 'none') {
    nextLayer = {
      ...nextLayer,
      backdrop: 'frost',
      backdropColor: prefersDarkScrim ? '#070B0E' : '#FFFFFF',
    };
  }

  return {
    layer: nextLayer,
    scrim: nextScrim,
  };
}

/**
 * Estimates effective scrim opacity (0..1) at vertical position `yPct` (0=top, 100=bottom),
 * matching the directional CSS stops in `buildDirectionalCssScrim`.
 */
export function estimateScrimAlphaAtY(
  scrim: CarouselSlideDesign['scrim'],
  yPct: number
): number {
  const { type, opacity } = scrim;
  const clampedY = Math.max(0, Math.min(100, Number.isFinite(yPct) ? yPct : 50));
  const op = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 0));
  if (type === 'none' || op <= 0.01) return 0;
  if (type === 'full') return Math.min(1, op * 0.82);
  if (type === 'bottom') {
    if (clampedY <= 18) return 0;
    if (clampedY <= 54) return op * 0.8 * ((clampedY - 18) / 36);
    return Math.min(1, op * (0.8 + 0.35 * ((clampedY - 54) / 46)));
  }
  if (type === 'top') {
    if (clampedY >= 82) return 0;
    if (clampedY >= 46) return op * 0.8 * ((82 - clampedY) / 36);
    return Math.min(1, op * (0.8 + 0.35 * ((46 - clampedY) / 46)));
  }
  if (type === 'mid-fade-bottom') {
    if (clampedY <= 22) return 0;
    if (clampedY <= 38) return op * 0.42 * ((clampedY - 22) / 16);
    if (clampedY <= 52) return op * (0.42 + 0.5 * ((clampedY - 38) / 14));
    if (clampedY <= 64) return op * (0.92 + 0.08 * ((clampedY - 52) / 12));
    return op;
  }
  if (type === 'mid-fade-top') {
    const invY = 100 - clampedY;
    if (invY <= 22) return 0;
    if (invY <= 38) return op * 0.42 * ((invY - 22) / 16);
    if (invY <= 52) return op * (0.42 + 0.5 * ((invY - 38) / 14));
    if (invY <= 64) return op * (0.92 + 0.08 * ((invY - 52) / 12));
    return op;
  }
  if (type === 'mid-split-bottom') {
    if (clampedY <= 46) return 0;
    if (clampedY <= 49) return op * 0.52 * ((clampedY - 46) / 3);
    if (clampedY <= 53) return op * (0.52 + 0.48 * ((clampedY - 49) / 4));
    return op;
  }
  // vignette
  const distFromCenter = Math.abs(clampedY - 50) / 50;
  return Math.min(1, op * (0.16 + 0.8 * distFromCenter));
}

/**
 * Guarantees WCAG AA (>= 4.5:1) legibility on every text layer by automatically fixing
 * dark text (e.g. `#334155` / `#0F172A`) that lands over a dark surface, dark scrim, or
 * unscrimmed photo region, while preserving legitimate high-contrast light-paper slides.
 */
export function ensureSlideTextReadability(
  design: CarouselSlideDesign,
  options?: { hasPhoto?: boolean }
): CarouselSlideDesign {
  const hasPhoto = Boolean(options?.hasPhoto ?? design.photoId);
  const scrimRgb = hexToRgb(design.scrim.color || '#070B0E');
  const scrimLum = computeRelativeLuminance(scrimRgb.r, scrimRgb.g, scrimRgb.b);
  const bgRgb = hexToRgb(design.backgroundColor || '#070B0E');
  const bgLum = computeRelativeLuminance(bgRgb.r, bgRgb.g, bgRgb.b);
  const isLightScrimColor = scrimLum >= 0.65;

  let changed = false;
  let needsDarkScrim = false;
  let anyLayerUsesLightScrim = false;
  const lightenedLayerYs: number[] = [];

  const nextLayers = design.textLayers.map((layer) => {
    if (!layer.text.trim()) return layer;

    const txtRgb = hexToRgb(layer.color || '#FFFFFF');
    const txtLum = computeRelativeLuminance(txtRgb.r, txtRgb.g, txtRgb.b);
    const alphaAtY = estimateScrimAlphaAtY(design.scrim, layer.y);

    const hasSolidLightBackdrop =
      layer.backdrop === 'solid' &&
      computeRelativeLuminance(
        hexToRgb(layer.backdropColor || '#0B1116').r,
        hexToRgb(layer.backdropColor || '#0B1116').g,
        hexToRgb(layer.backdropColor || '#0B1116').b
      ) >= 0.65;

    const hasSolidDarkBackdrop =
      layer.backdrop === 'solid' &&
      computeRelativeLuminance(
        hexToRgb(layer.backdropColor || '#0B1116').r,
        hexToRgb(layer.backdropColor || '#0B1116').g,
        hexToRgb(layer.backdropColor || '#0B1116').b
      ) < 0.22;

    const sitsOnOpaqueLightScrim = isLightScrimColor && alphaAtY >= 0.78;
    if (sitsOnOpaqueLightScrim && txtLum < 0.32) {
      anyLayerUsesLightScrim = true;
    }

    // 1. Dark or muted text (`#334155`, `#0F172A`, `#475569`) NOT protected by an opaque light scrim/backdrop
    if (txtLum < 0.28) {
      const darkBaseLum = hasPhoto
        ? 0.08
        : design.scrim.type.startsWith('mid-')
          ? 0.03
          : bgLum;
      const evalDark = evaluateLayerReadability(
        darkBaseLum,
        layer.color,
        alphaAtY,
        design.scrim.color,
        layer.backdrop,
        layer.backdropColor
      );

      if (!sitsOnOpaqueLightScrim && !hasSolidLightBackdrop && evalDark.contrastRatio < 4.5) {
        changed = true;
        needsDarkScrim = true;
        lightenedLayerYs.push(layer.y);
        const upgradedColor = layer.role === 'headline' || layer.role === 'kicker' ? '#FFFFFF' : '#F1F5F9';
        const backdropRgb = hexToRgb(layer.backdropColor || '#070B0E');
        const backdropIsLight =
          layer.backdrop !== 'none' &&
          computeRelativeLuminance(backdropRgb.r, backdropRgb.g, backdropRgb.b) > 0.5;
        return {
          ...layer,
          color: upgradedColor,
          shadowStrength: Math.max(layer.shadowStrength, 0.58),
          ...(backdropIsLight ? { backdropColor: '#070B0E' } : {}),
        };
      }
    }

    // 2. Light text sitting directly over an opaque white/paper scrim with no dark backdrop
    if (txtLum >= 0.58 && sitsOnOpaqueLightScrim && !hasSolidDarkBackdrop) {
      const evalLight = evaluateLayerReadability(
        0.92,
        layer.color,
        alphaAtY,
        design.scrim.color,
        layer.backdrop,
        layer.backdropColor
      );
      if (evalLight.contrastRatio < 4.5) {
        changed = true;
        anyLayerUsesLightScrim = true;
        return {
          ...layer,
          color: layer.role === 'headline' || layer.role === 'kicker' ? '#0F172A' : '#1E293B',
          shadowStrength: Math.min(layer.shadowStrength, 0.06),
        };
      }
    }

    // 3. Light text over a raw photo with zero scrim and no backdrop -> ensure readability scrim
    if (hasPhoto && txtLum >= 0.55 && !hasSolidDarkBackdrop && (design.scrim.type === 'none' || (!isLightScrimColor && alphaAtY < 0.35))) {
      needsDarkScrim = true;
      lightenedLayerYs.push(layer.y);
      if (layer.shadowStrength < 0.5) {
        changed = true;
        return {
          ...layer,
          shadowStrength: 0.58,
        };
      }
    }

    return layer;
  });

  if (!changed && !needsDarkScrim) {
    return design;
  }

  let nextScrim = design.scrim;
  let finalLayers = nextLayers;

  if (needsDarkScrim) {
    const avgY =
      lightenedLayerYs.length > 0
        ? lightenedLayerYs.reduce((a, b) => a + b, 0) / lightenedLayerYs.length
        : 75;

    if (!anyLayerUsesLightScrim) {
      const desiredType: CarouselScrimType =
        design.scrim.type === 'none' || isLightScrimColor
          ? avgY < 42
            ? 'top'
            : avgY > 58
              ? 'bottom'
              : 'full'
          : design.scrim.type;
      const desiredOpacity = Math.max(design.scrim.opacity, 0.78);
      if (
        design.scrim.type !== desiredType ||
        isLightScrimColor ||
        design.scrim.opacity < desiredOpacity
      ) {
        nextScrim = {
          type: desiredType,
          color: '#070B0E',
          opacity: desiredOpacity,
        };
        changed = true;
      }
    } else {
      // Split slide where another layer legitimately uses the light scrim: protect lightened layers with a dark frosted pill
      finalLayers = nextLayers.map((layer) => {
        if (!lightenedLayerYs.includes(layer.y) || layer.backdrop !== 'none') return layer;
        changed = true;
        return {
          ...layer,
          backdrop: 'frost' as const,
          backdropColor: '#070B0E',
          shadowStrength: Math.max(layer.shadowStrength, 0.62),
        };
      });
    }
  }

  if (!changed) return design;
  return {
    ...design,
    scrim: nextScrim,
    textLayers: finalLayers,
  };
}

// ============================================================================
// POSITIONING, SMART REPOSITION & LAYOUT ISSUE DETECTION
// ============================================================================

export function clampPositionWithSnap(
  x: number,
  y: number,
  snapEnabled = true
): {
  x: number;
  y: number;
  snappedX: number | null;
  snappedY: number | null;
} {
  const clampedX = clampNum(x, 50, CAROUSEL_SAFE_MARGIN_PCT.left, 100 - CAROUSEL_SAFE_MARGIN_PCT.right);
  const clampedY = clampNum(y, 50, CAROUSEL_SAFE_MARGIN_PCT.top, 100 - CAROUSEL_SAFE_MARGIN_PCT.bottom);

  if (!snapEnabled) {
    return {
      x: Math.round(clampedX * 10) / 10,
      y: Math.round(clampedY * 10) / 10,
      snappedX: null,
      snappedY: null,
    };
  }

  const snapTargetsX = [10, 25, 33, 50, 67, 75, 90];
  const snapTargetsY = [10, 20, 33, 50, 67, 80, 90];
  const threshold = 2.4;

  let outX = clampedX;
  let snappedX: number | null = null;
  for (const t of snapTargetsX) {
    if (Math.abs(clampedX - t) <= threshold) {
      outX = t;
      snappedX = t;
      break;
    }
  }

  let outY = clampedY;
  let snappedY: number | null = null;
  for (const t of snapTargetsY) {
    if (Math.abs(clampedY - t) <= threshold) {
      outY = t;
      snappedY = t;
      break;
    }
  }

  return {
    x: Math.round(outX * 10) / 10,
    y: Math.round(outY * 10) / 10,
    snappedX,
    snappedY,
  };
}

interface EstimatedBoxPct {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  height: number;
  width: number;
}

function estimateLayerBoxPct(
  layer: CarouselTextLayer,
  aspectRatio: CarouselAspectRatio
): EstimatedBoxPct {
  const dims = getExportDimensions(aspectRatio);
  const scale = getTypographyCanvasScale(aspectRatio);
  const fontSizePx = layer.fontSize * scale;
  const maxBoxWidthPx = (layer.maxWidth / 100) * dims.width;

  const cleanText = layer.text.replace(/\*/g, '').trim();
  const paragraphs = cleanText.length > 0 ? cleanText.split('\n') : [''];
  let totalLines = 0;
  let maxUsedChars = 0;

  // Approximate character advance width (~0.5 * fontSize) for reliable multi-aspect estimates
  const avgCharWidthPx = Math.max(6, fontSizePx * (0.48 + Math.max(0, layer.letterSpacing) * 0.65));
  const charsPerLine = Math.max(6, Math.floor(maxBoxWidthPx / avgCharWidthPx));

  for (const p of paragraphs) {
    const len = p.trim().length;
    maxUsedChars = Math.max(maxUsedChars, Math.min(len, charsPerLine));
    if (len === 0) {
      totalLines += 1;
    } else {
      totalLines += Math.max(1, Math.ceil(len / charsPerLine));
    }
  }

  const lineHeightPx = fontSizePx * Math.max(0.85, layer.lineHeight);
  const padY = layer.backdrop !== 'none' ? fontSizePx * 0.45 : 0;
  const boxHeightPx = totalLines * lineHeightPx + padY;
  const heightPct = Math.max(2.2, (boxHeightPx / dims.height) * 100);

  const estimatedContentWidthPct = Math.min(
    layer.maxWidth,
    Math.max(12, ((maxUsedChars * avgCharWidthPx + (layer.backdrop !== 'none' ? fontSizePx * 0.8 : 0)) / dims.width) * 100)
  );
  const widthPct = layer.backdrop !== 'none' ? Math.min(layer.maxWidth, Math.max(estimatedContentWidthPct, Math.min(layer.maxWidth, 24))) : layer.maxWidth;

  const halfW = widthPct / 2;
  const halfH = heightPct / 2;

  return {
    id: layer.id,
    left: layer.x - halfW,
    right: layer.x + halfW,
    top: layer.y - halfH,
    bottom: layer.y + halfH,
    height: heightPct,
    width: widthPct,
  };
}

function boxesOverlap(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
  bufferPct = 0
): boolean {
  return !(
    a.right + bufferPct <= b.left ||
    b.right + bufferPct <= a.left ||
    a.bottom + bufferPct <= b.top ||
    b.bottom + bufferPct <= a.top
  );
}

export function detectSlideLayoutIssues(
  design: CarouselSlideDesign,
  aspectRatio: CarouselAspectRatio = '4:5'
): CarouselLayoutIssue[] {
  const issues: CarouselLayoutIssue[] = [];
  const visibleLayers = design.textLayers.filter((l) => l.text.trim().length > 0);
  const boxes = visibleLayers.map((l) => ({
    layer: l,
    box: estimateLayerBoxPct(l, aspectRatio),
  }));

  // 1. Safe-margin clipping check
  const clippingIds: string[] = [];
  for (const { layer, box } of boxes) {
    const maxEdgeLeft = layer.x - layer.maxWidth / 2;
    const maxEdgeRight = layer.x + layer.maxWidth / 2;
    if (
      maxEdgeLeft < CAROUSEL_SAFE_MARGIN_PCT.left - 1.5 ||
      maxEdgeRight > 100 - CAROUSEL_SAFE_MARGIN_PCT.right + 1.5 ||
      box.top < CAROUSEL_SAFE_MARGIN_PCT.top - 1.5 ||
      box.bottom > 100 - CAROUSEL_SAFE_MARGIN_PCT.bottom + 1.5
    ) {
      clippingIds.push(layer.id);
    }
  }
  if (clippingIds.length > 0) {
    issues.push({
      kind: 'clipping',
      message: `${clippingIds.length} text block(s) extend outside safe margins.`,
      layerIds: clippingIds,
    });
  }

  // 2. Subject / protected-zone collision check
  const subjectIds: string[] = [];
  if (design.protectedZones.length > 0) {
    for (const { layer, box } of boxes) {
      const hitsZone = design.protectedZones.some((z) => {
        const zBox = {
          left: z.x - z.w / 2,
          right: z.x + z.w / 2,
          top: z.y - z.h / 2,
          bottom: z.y + z.h / 2,
        };
        return boxesOverlap(box, zBox, CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT);
      });
      if (hitsZone) {
        subjectIds.push(layer.id);
      }
    }
  }
  if (subjectIds.length > 0) {
    issues.push({
      kind: 'subject-block',
      message: `${subjectIds.length} text block(s) cover a key visual zone.`,
      layerIds: subjectIds,
    });
  }

  // 3. Text-to-text overlap check
  const overlapSet = new Set<string>();
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxesOverlap(boxes[i].box, boxes[j].box, -0.5)) {
        overlapSet.add(boxes[i].layer.id);
        overlapSet.add(boxes[j].layer.id);
      }
    }
  }
  if (overlapSet.size > 0) {
    issues.push({
      kind: 'overlap',
      message: `${overlapSet.size} text layers overlap each other.`,
      layerIds: Array.from(overlapSet),
    });
  }

  // 4. Severe accidental rotation / orientation check
  const orientationIds = visibleLayers
    .filter((l) => Math.abs(l.rotation) > 25)
    .map((l) => l.id);
  if (orientationIds.length > 0) {
    issues.push({
      kind: 'orientation',
      message: `${orientationIds.length} text layer(s) have extreme rotation angles.`,
      layerIds: orientationIds,
    });
  }

  return issues;
}

export function smartRepositionSlideLayout(
  design: CarouselSlideDesign,
  aspectRatio: CarouselAspectRatio,
  aiAuditSlide?: {
    detectedKeyElements?: CarouselProtectedZone[];
    layerFixes?: Array<{
      id: string;
      x: number;
      y: number;
      maxWidth?: number;
      fontSize?: number;
      align?: 'left' | 'center' | 'right';
      rotation: number;
    }>;
  } | null
): {
  design: CarouselSlideDesign;
  changed: boolean;
  movedLayerIds: string[];
  clearedVisualElements: string[];
  summary: string;
} {
  const movedSet = new Set<string>();
  const clearedElements = new Set<string>();

  const combinedZones: CarouselProtectedZone[] = [...design.protectedZones];
  if (aiAuditSlide?.detectedKeyElements?.length) {
    for (const el of aiAuditSlide.detectedKeyElements) {
      combinedZones.push(el);
    }
  }

  const aiFixMap = new Map(
    (aiAuditSlide?.layerFixes || []).map((f) => [f.id, f])
  );

  // Step 1: Apply AI layer fixes + enforce safe bounds & reset extreme rotations
  let nextLayers: CarouselTextLayer[] = design.textLayers.map((layer) => {
    let next = { ...layer };
    const aiFix = aiFixMap.get(layer.id);
    if (aiFix) {
      next = {
        ...next,
        x: aiFix.x,
        y: aiFix.y,
        ...(aiFix.maxWidth !== undefined ? { maxWidth: aiFix.maxWidth } : {}),
        ...(aiFix.fontSize !== undefined ? { fontSize: aiFix.fontSize } : {}),
        ...(aiFix.align !== undefined ? { align: aiFix.align } : {}),
        rotation: Math.abs(aiFix.rotation) > 25 ? 0 : aiFix.rotation,
      };
      movedSet.add(layer.id);
    }

    if (Math.abs(next.rotation) > 25) {
      next.rotation = 0;
      movedSet.add(layer.id);
    }

    const maxHalfW = next.maxWidth / 2;
    const minX = CAROUSEL_SAFE_MARGIN_PCT.left + maxHalfW;
    const maxX = 100 - CAROUSEL_SAFE_MARGIN_PCT.right - maxHalfW;
    if (minX <= maxX) {
      const clampedX = Math.max(minX, Math.min(maxX, next.x));
      if (Math.abs(clampedX - next.x) > 0.2) {
        next.x = Number(clampedX.toFixed(1));
        movedSet.add(layer.id);
      }
    } else {
      next.maxWidth = Math.min(next.maxWidth, 86);
      next.x = 50;
      movedSet.add(layer.id);
    }

    const est = estimateLayerBoxPct(next, aspectRatio);
    const minY = CAROUSEL_SAFE_MARGIN_PCT.top + est.height / 2;
    const maxY = 100 - CAROUSEL_SAFE_MARGIN_PCT.bottom - est.height / 2;
    if (minY <= maxY) {
      const clampedY = Math.max(minY, Math.min(maxY, next.y));
      if (Math.abs(clampedY - next.y) > 0.2) {
        next.y = Number(clampedY.toFixed(1));
        movedSet.add(layer.id);
      }
    }

    return next;
  });

  // Step 2: Push layers clear of protected zones
  if (combinedZones.length > 0) {
    nextLayers = nextLayers.map((layer) => {
      if (!layer.text.trim()) return layer;
      let candidate = { ...layer };
      for (const z of combinedZones) {
        const box = estimateLayerBoxPct(candidate, aspectRatio);
        const zBox = {
          left: z.x - z.w / 2,
          right: z.x + z.w / 2,
          top: z.y - z.h / 2,
          bottom: z.y + z.h / 2,
        };
        if (boxesOverlap(box, zBox, CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT)) {
          clearedElements.add(z.label);
          const spaceAbove = zBox.top - CAROUSEL_SAFE_MARGIN_PCT.top;
          const spaceBelow = 100 - CAROUSEL_SAFE_MARGIN_PCT.bottom - zBox.bottom;
          if (spaceBelow >= box.height + CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT || spaceBelow >= spaceAbove) {
            candidate.y = Number(
              Math.min(
                100 - CAROUSEL_SAFE_MARGIN_PCT.bottom - box.height / 2,
                zBox.bottom + CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT + box.height / 2
              ).toFixed(1)
            );
          } else {
            candidate.y = Number(
              Math.max(
                CAROUSEL_SAFE_MARGIN_PCT.top + box.height / 2,
                zBox.top - CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT - box.height / 2
              ).toFixed(1)
            );
          }
          movedSet.add(layer.id);
        }
      }
      return candidate;
    });
  }

  // Step 3: Resolve any vertical overlaps between text layers sorted top-to-bottom
  const indexed = nextLayers
    .map((layer, idx) => ({ layer, idx }))
    .sort((a, b) => a.layer.y - b.layer.y);

  for (let i = 1; i < indexed.length; i++) {
    const prev = indexed[i - 1].layer;
    const curr = indexed[i].layer;
    if (!prev.text.trim() || !curr.text.trim()) continue;
    const prevBox = estimateLayerBoxPct(prev, aspectRatio);
    const currBox = estimateLayerBoxPct(curr, aspectRatio);
    if (boxesOverlap(prevBox, currBox, 1.0)) {
      const targetY = Math.min(
        100 - CAROUSEL_SAFE_MARGIN_PCT.bottom - currBox.height / 2,
        prevBox.bottom + 2.5 + currBox.height / 2
      );
      if (Math.abs(targetY - curr.y) > 0.2) {
        curr.y = Number(targetY.toFixed(1));
        movedSet.add(curr.id);
      }
    }
  }

  const movedLayerIds = Array.from(movedSet);
  const changed = movedLayerIds.length > 0;
  const nextDesign: CarouselSlideDesign = changed
    ? { ...design, textLayers: nextLayers }
    : design;

  const summary = changed
    ? `Adjusted ${movedLayerIds.length} text block${movedLayerIds.length === 1 ? '' : 's'} into safe layout zones.`
    : 'All text layers already sit cleanly inside safe margins.';

  return {
    design: nextDesign,
    changed,
    movedLayerIds,
    clearedVisualElements: Array.from(clearedElements),
    summary,
  };
}

// ============================================================================
// CLIENT-SIDE STORE ZIP ARCHIVE GENERATOR
// ============================================================================

let crc32Table: Uint32Array | null = null;

function getCrc32Table(): Uint32Array {
  if (crc32Table) return crc32Table;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  crc32Table = table;
  return table;
}

function computeCrc32(bytes: Uint8Array): number {
  const table = getCrc32Table();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildStoredZipArchive(
  files: Array<{ name: string; bytes: Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = file.bytes;
    const crc = computeCrc32(data);

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE compression method
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0x5421, true); // mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalLength);
  let cursor = 0;

  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);

  return output;
}
