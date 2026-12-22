export type VisualAspectRatio = '9:16' | '4:5';

export type VisualLayoutMode = 'single' | 'split' | 'contact3' | 'polaroid';

export type TastePackId =
  | 'night-cinema'
  | 'raw-documentary'
  | 'clean-tech'
  | 'sport-performance'
  | 'editorial-magazine'
  | 'warm-minimalist'
  | 'brand-kit';

export type CuratedFontId =
  | 'oswald'
  | 'bebas'
  | 'playfair'
  | 'jetbrains-mono'
  | 'inter'
  | 'caveat';

export type GraphicOverlayKind =
  | 'viewfinder-hud'
  | 'timestamp'
  | 'hairline-divider'
  | 'glass-callout'
  | 'stat-bar'
  | 'film-border-35mm'
  | 'polaroid-frame'
  | 'hand-arrow'
  | 'underline-stroke'
  | 'highlighter-swipe'
  | 'corner-accents';

export type TextLayerRole = 'headline' | 'subhead' | 'tag' | 'cta-pill';

export interface ColorGradeSettings {
  /** -50..+50 exposure stops */
  exposure: number;
  /** -50..+50 contrast */
  contrast: number;
  /** -50..+50 highlights/shadows recovery */
  highlightsShadows: number;
  /** -50..+50 cool-to-warm shift */
  warmth: number;
  /** 0..60 lifted blacks matte floor */
  matteLift: number;
  /** -60..+60 saturation */
  saturation: number;
  /** 0..85 edge vignette */
  vignette: number;
  /** 0..65 35mm organic film grain */
  filmGrain: number;
  /** 0..60 subtle halation / highlight bloom */
  halation: number;
  /** 0..85 top/bottom readability gradient scrim */
  readabilityScrim: number;
}

export interface PhotoSlotAsset {
  slotIndex: number;
  /** Blob URL or data URL — guaranteed CORS-safe for canvas export */
  src: string | null;
  /** Optional Image Note id for reload/persistence */
  imageNoteId?: string | null;
  /** Display label */
  label?: string;
  /** Normalized pan offsets (-0.5..0.5) & zoom (1..2.4) */
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export interface GraphicOverlayLayer {
  id: string;
  kind: GraphicOverlayKind;
  visible: boolean;
  /** Normalized center anchor (0..1 of canvas width/height) */
  x: number;
  y: number;
  /** Uniform scale multiplier (0.4..2.4) */
  scale: number;
  /** Rotation in degrees (-180..180) */
  rotation: number;
  /** Horizontal flip (especially useful for hand-drawn arrows) */
  flipX: boolean;
  color: string;
  secondaryColor?: string;
  strokeWidth: number;
  opacity: number;
  /** Editable text for HUD / Timestamp / Glass Callout / Stat Bar */
  label?: string;
  sublabel?: string;
  /** Stat bar progress 0..100 */
  metricValue?: number;
}

export interface TextLayer {
  id: string;
  role: TextLayerRole;
  text: string;
  visible: boolean;
  /** Normalized anchor (0..1 of canvas width/height) */
  x: number;
  y: number;
  /** Max text box width as fraction of canvas width (0.3..0.92) */
  maxWidthRatio: number;
  fontId: CuratedFontId;
  /** Font size in 1080px reference coordinate space */
  fontSize: number;
  fontWeight: number;
  italic?: boolean;
  uppercase?: boolean;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  color: string;
  shadow: boolean;
  outline: boolean;
  pillBackground: boolean;
  pillColor: string;
  opacity: number;
}

export interface VisualSlide {
  id: string;
  title: string;
  tastePackId: TastePackId;
  layoutMode: VisualLayoutMode;
  backgroundColor: string;
  grade: ColorGradeSettings;
  photos: PhotoSlotAsset[];
  graphics: GraphicOverlayLayer[];
  texts: TextLayer[];
}

export interface VisualProjectState {
  version: 1;
  projectId: string;
  linkedScriptId?: string;
  title: string;
  aspectRatio: VisualAspectRatio;
  slides: VisualSlide[];
  activeSlideIndex: number;
  updatedAt: string;
}

export interface VisualStudioSeedSlide {
  title?: string;
  headline?: string;
  subhead?: string;
  tag?: string;
  cta?: string;
  imageNoteId?: string | null;
  imageSrc?: string | null;
  imageLabel?: string;
}

export interface VisualStudioSeedPayload {
  id: string;
  source: 'ig-story' | 'carousel' | 'image-note' | 'script-teaser';
  title: string;
  aspectRatio?: VisualAspectRatio;
  tastePackId?: TastePackId;
  slides: VisualStudioSeedSlide[];
}

export interface AiArtDirectorResult {
  recommendedPack: Exclude<TastePackId, 'brand-kit'>;
  safeTextZone: 'top' | 'middle' | 'bottom';
  recommendedScrim: number;
  hookSuggestions: [string, string, string];
  ctaSuggestion: string;
  rationale: string;
}

export interface VisualKitSummary {
  primaryAccentHex?: string;
  secondaryAccentHex?: string;
  fontPairingId?: string;
  defaultAspectRatio?: string;
  scrimIntensity?: number | string;
  watermarkHandle?: string;
  showWatermark?: boolean;
}

export function getExportDimensions(aspectRatio: VisualAspectRatio): {
  width: number;
  height: number;
} {
  return aspectRatio === '4:5'
    ? { width: 1080, height: 1350 }
    : { width: 1080, height: 1920 };
}

export function getPhotoSlotCount(layoutMode: VisualLayoutMode): number {
  switch (layoutMode) {
    case 'split':
      return 2;
    case 'contact3':
      return 3;
    case 'polaroid':
    case 'single':
    default:
      return 1;
  }
}
