import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  CarouselAspectRatio,
  CarouselDisplacementWavePreset,
  CarouselImageAdjustments,
  CarouselOverlayDirection,
  CarouselOverlayEffects,
  CarouselScrimType,
  CarouselSlideDesign,
  buildDefaultSlideDesign,
  computeRelativeLuminance,
  hexToRgb,
  resolveSmartTextEffectColor,
  sanitizeSlideDesign,
} from './carouselPhotoUtils';
import type { CarouselSlide } from './carouselUtils';

export interface CarouselDisplacementPreset {
  id: string;
  name: string;
  tagline: string;
  scrimType: CarouselScrimType;
  scrimColor: string;
  scrimOpacity: number;
  backgroundColor: string;
  primaryText: string;
  secondaryText: string;
  accentText: string;
  overlayEffects: CarouselOverlayEffects;
  previewGradient: string;
}

export const DEFAULT_OVERLAY_EFFECTS: CarouselOverlayEffects = {
  direction: 'bottom',
  stretchX: 100,
  stretchY: 100,
  curveDepth: 0,
  displacementPreset: 'none',
  displacementIntensity: 55,
};

export const ZERO_STATE_OVERLAY_EFFECTS: CarouselOverlayEffects = {
  direction: 'bottom',
  stretchX: 100,
  stretchY: 100,
  curveDepth: 0,
  displacementPreset: 'none',
  displacementIntensity: 0,
};

export const DEFAULT_IMAGE_ADJUSTMENTS: CarouselImageAdjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  blur: 0,
};

export const CAROUSEL_DISPLACEMENT_PRESETS: readonly CarouselDisplacementPreset[] = [
  {
    id: 'disp-white-mid-down',
    name: 'White Mid ↓',
    tagline: 'Clean white editorial gradient rising to mid-frame',
    scrimType: 'mid-fade-bottom',
    scrimColor: '#FFFFFF',
    scrimOpacity: 1,
    backgroundColor: '#FFFFFF',
    primaryText: '#0F172A',
    secondaryText: '#334155',
    accentText: '#C2410C',
    overlayEffects: {
      direction: 'bottom',
      stretchX: 100,
      stretchY: 100,
      curveDepth: 0,
      displacementPreset: 'none',
      displacementIntensity: 55,
    },
    previewGradient: 'linear-gradient(to bottom, #334155 18%, rgba(255,255,255,0.45) 45%, #FFFFFF 66%)',
  },
  {
    id: 'disp-white-mid-up',
    name: 'White Mid ↑',
    tagline: 'Inverted white fade descending from top for upper hooks',
    scrimType: 'mid-fade-top',
    scrimColor: '#FFFFFF',
    scrimOpacity: 0.98,
    backgroundColor: '#FFFFFF',
    primaryText: '#0F172A',
    secondaryText: '#334155',
    accentText: '#4338CA',
    overlayEffects: {
      direction: 'top',
      stretchX: 100,
      stretchY: 100,
      curveDepth: 0,
      displacementPreset: 'none',
      displacementIntensity: 55,
    },
    previewGradient: 'linear-gradient(to top, #334155 18%, rgba(255,255,255,0.45) 45%, #FFFFFF 66%)',
  },
  {
    id: 'disp-curved-arch-down',
    name: 'Curved Arch ↓',
    tagline: 'Smooth curved white dome sweeping upward from the bottom edge',
    scrimType: 'mid-fade-bottom',
    scrimColor: '#FFFFFF',
    scrimOpacity: 0.98,
    backgroundColor: '#FFFFFF',
    primaryText: '#0F172A',
    secondaryText: '#334155',
    accentText: '#C2410C',
    overlayEffects: {
      direction: 'bottom',
      stretchX: 106,
      stretchY: 105,
      curveDepth: 68,
      displacementPreset: 'curved',
      displacementIntensity: 72,
    },
    previewGradient: 'radial-gradient(ellipse 130% 62% at 50% 100%, #FFFFFF 54%, rgba(255,255,255,0.2) 74%, #334155 100%)',
  },
  {
    id: 'disp-curved-arch-up',
    name: 'Curved Dome ↑',
    tagline: 'Inverted curved white arch hugging top-aligned headlines',
    scrimType: 'mid-fade-top',
    scrimColor: '#FFFFFF',
    scrimOpacity: 0.98,
    backgroundColor: '#FFFFFF',
    primaryText: '#0F172A',
    secondaryText: '#334155',
    accentText: '#1D4ED8',
    overlayEffects: {
      direction: 'top',
      stretchX: 106,
      stretchY: 105,
      curveDepth: 68,
      displacementPreset: 'curved',
      displacementIntensity: 72,
    },
    previewGradient: 'radial-gradient(ellipse 130% 62% at 50% 0%, #FFFFFF 54%, rgba(255,255,255,0.2) 74%, #334155 100%)',
  },
  {
    id: 'disp-ripple',
    name: 'Ripple',
    tagline: 'Concentric multi-crest gradient ripples fanning across the subject',
    scrimType: 'mid-fade-bottom',
    scrimColor: '#F8FAFC',
    scrimOpacity: 0.95,
    backgroundColor: '#F8FAFC',
    primaryText: '#090D16',
    secondaryText: '#334155',
    accentText: '#0284C7',
    overlayEffects: {
      direction: 'bottom',
      stretchX: 112,
      stretchY: 100,
      curveDepth: 55,
      displacementPreset: 'ripple',
      displacementIntensity: 75,
    },
    previewGradient: 'repeating-radial-gradient(circle at 50% 85%, #F8FAFC 0 12px, rgba(51,65,85,0.55) 14px 22px)',
  },
  {
    id: 'disp-glitch',
    name: 'Glitch',
    tagline: 'Stepped digital scanline slices breaking up the mid-frame edge',
    scrimType: 'mid-split-bottom',
    scrimColor: '#070B0E',
    scrimOpacity: 0.96,
    backgroundColor: '#070B0E',
    primaryText: '#F8FAFC',
    secondaryText: '#CBD5E1',
    accentText: '#2BB3C0',
    overlayEffects: {
      direction: 'bottom',
      stretchX: 115,
      stretchY: 100,
      curveDepth: 48,
      displacementPreset: 'glitch',
      displacementIntensity: 82,
    },
    previewGradient: 'linear-gradient(to bottom, #1E293B 40%, #2BB3C0 45%, #070B0E 52%)',
  },
  {
    id: 'disp-wavy',
    name: 'Wavy',
    tagline: 'Organic dual-sine editorial wave flowing across the horizon',
    scrimType: 'mid-fade-bottom',
    scrimColor: '#FAF7F0',
    scrimOpacity: 0.98,
    backgroundColor: '#FAF7F0',
    primaryText: '#1C1917',
    secondaryText: '#44403C',
    accentText: '#B45309',
    overlayEffects: {
      direction: 'bottom',
      stretchX: 104,
      stretchY: 102,
      curveDepth: 62,
      displacementPreset: 'wavy',
      displacementIntensity: 68,
    },
    previewGradient: 'linear-gradient(170deg, #44403C 22%, rgba(250,247,240,0.6) 48%, #FAF7F0 68%)',
  },
  {
    id: 'disp-liquid',
    name: 'Liquid',
    tagline: 'Fluid molten melt curve pouring smoothly around focal copy',
    scrimType: 'mid-fade-bottom',
    scrimColor: '#0B1218',
    scrimOpacity: 0.96,
    backgroundColor: '#0B1218',
    primaryText: '#FFFFFF',
    secondaryText: '#D7E2E7',
    accentText: '#F28C28',
    overlayEffects: {
      direction: 'bottom',
      stretchX: 110,
      stretchY: 108,
      curveDepth: 78,
      displacementPreset: 'liquid',
      displacementIntensity: 80,
    },
    previewGradient: 'radial-gradient(circle at 30% 90%, #0B1218 42%, #F28C28 52%, #1E293B 80%)',
  },
  {
    id: 'disp-side-left',
    name: 'Left Sweep ←',
    tagline: 'Lateral white curve sweeping from left edge for split-portrait layouts',
    scrimType: 'mid-fade-bottom',
    scrimColor: '#FFFFFF',
    scrimOpacity: 0.96,
    backgroundColor: '#FFFFFF',
    primaryText: '#0F172A',
    secondaryText: '#334155',
    accentText: '#C2410C',
    overlayEffects: {
      direction: 'left',
      stretchX: 100,
      stretchY: 105,
      curveDepth: 54,
      displacementPreset: 'curved',
      displacementIntensity: 65,
    },
    previewGradient: 'linear-gradient(to right, #FFFFFF 38%, rgba(255,255,255,0.4) 60%, #334155 100%)',
  },
  {
    id: 'disp-side-right',
    name: 'Right Sweep →',
    tagline: 'Lateral obsidian wave sweeping from right edge for portrait frames',
    scrimType: 'mid-fade-bottom',
    scrimColor: '#070B0E',
    scrimOpacity: 0.95,
    backgroundColor: '#070B0E',
    primaryText: '#F8FAFC',
    secondaryText: '#CBD5E1',
    accentText: '#F28C28',
    overlayEffects: {
      direction: 'right',
      stretchX: 100,
      stretchY: 105,
      curveDepth: 54,
      displacementPreset: 'wavy',
      displacementIntensity: 65,
    },
    previewGradient: 'linear-gradient(to left, #070B0E 38%, rgba(7,11,14,0.4) 60%, #334155 100%)',
  },
];

export function resolveOverlayEffects(design: CarouselSlideDesign): CarouselOverlayEffects {
  if (design.overlayEffects) {
    return design.overlayEffects;
  }
  const inferredDir: CarouselOverlayDirection =
    design.scrim.type === 'top' || design.scrim.type === 'mid-fade-top'
      ? 'top'
      : design.scrim.type === 'vignette'
        ? 'center'
        : 'bottom';
  return {
    ...DEFAULT_OVERLAY_EFFECTS,
    direction: inferredDir,
  };
}

export function flipOverlayDirection(direction: CarouselOverlayDirection): CarouselOverlayDirection {
  switch (direction) {
    case 'bottom':
      return 'top';
    case 'top':
      return 'bottom';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
    case 'center':
    default:
      return 'bottom';
  }
}

export function syncScrimTypeWithDirection(
  scrimType: CarouselScrimType,
  direction: CarouselOverlayDirection
): CarouselScrimType {
  if (direction === 'top') {
    if (scrimType === 'mid-fade-bottom' || scrimType === 'mid-split-bottom') return 'mid-fade-top';
    if (scrimType === 'bottom') return 'top';
  }
  if (direction === 'bottom') {
    if (scrimType === 'mid-fade-top') return 'mid-fade-bottom';
    if (scrimType === 'top') return 'bottom';
  }
  if (direction === 'center' && scrimType === 'none') {
    return 'vignette';
  }
  return scrimType;
}

export function computeOverlayTransformStyle(effects: CarouselOverlayEffects): {
  transform: string;
  transformOrigin: string;
} {
  const sx = Math.max(0.25, Math.min(2, effects.stretchX / 100));
  const sy = Math.max(0.25, Math.min(2, effects.stretchY / 100));
  const originMap: Record<CarouselOverlayDirection, string> = {
    bottom: 'center bottom',
    top: 'center top',
    left: 'left center',
    right: 'right center',
    center: 'center center',
  };
  return {
    transform: `scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
    transformOrigin: originMap[effects.direction] ?? 'center bottom',
  };
}

/**
 * Generates normalized 0..100 coordinates for an SVG / Canvas2D displacement overlay polygon
 * supporting Curved, Ripple, Glitch, Wavy, and Liquid displacement shapes across all directions.
 */
export function buildDisplacementOverlayPath(
  effects: CarouselOverlayEffects,
  scrimType: CarouselScrimType
): { svgPath: string; points: Array<[number, number]> } | null {
  const { displacementPreset, curveDepth, displacementIntensity, direction } = effects;
  if (displacementPreset === 'none' && curveDepth <= 2) {
    return null;
  }

  const preset: CarouselDisplacementWavePreset =
    displacementPreset === 'none' ? 'curved' : displacementPreset;
  const amp = Math.max(
    4,
    Math.min(26, (curveDepth * 0.16 + displacementIntensity * 0.12))
  );
  const midLine = scrimType === 'mid-split-bottom' ? 50 : 48;
  const steps = preset === 'glitch' ? 12 : 24;

  // Compute wave curve along t in [0..1] returning edge offset from baseline
  const sampleWave = (t: number, idx: number): number => {
    switch (preset) {
      case 'curved': {
        // Smooth symmetric parabolic arch
        const bell = Math.sin(Math.PI * t);
        return -amp * bell;
      }
      case 'ripple': {
        // Concentric harmonic ripple waves
        const bell = 0.45 + 0.55 * Math.sin(Math.PI * t);
        return -Math.sin(t * Math.PI * 5) * amp * 0.52 * bell - amp * 0.25;
      }
      case 'glitch': {
        // Stepped rectangular digital slices
        const pattern = [0.7, -0.8, 0.35, -0.95, 0.9, -0.35, 0.6, -0.65, 0.2, -0.75, 0.55, -0.25];
        return pattern[idx % pattern.length] * amp * 0.72;
      }
      case 'wavy': {
        return Math.sin(t * Math.PI * 3) * amp * 0.65;
      }
      case 'liquid': {
        return (
          Math.sin(t * Math.PI * 2.4 + 0.4) * amp * 0.7 +
          Math.cos(t * Math.PI * 4.2) * amp * 0.3
        );
      }
      default:
        return 0;
    }
  };

  const pts: Array<[number, number]> = [];
  if (direction === 'top') {
    pts.push([0, 0]);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = t * 100;
      const y = Math.max(8, Math.min(92, midLine - sampleWave(t, i)));
      if (preset === 'glitch' && pts.length > 1) {
        const prevY = pts[pts.length - 1][1];
        pts.push([x, prevY]);
      }
      pts.push([x, y]);
    }
    pts.push([100, 0]);
  } else if (direction === 'left') {
    pts.push([0, 0]);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = t * 100;
      const x = Math.max(8, Math.min(92, midLine - sampleWave(t, i)));
      if (preset === 'glitch' && pts.length > 1) {
        const prevX = pts[pts.length - 1][0];
        pts.push([prevX, y]);
      }
      pts.push([x, y]);
    }
    pts.push([0, 100]);
  } else if (direction === 'right') {
    pts.push([100, 0]);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = t * 100;
      const x = Math.max(8, Math.min(92, 100 - midLine + sampleWave(t, i)));
      if (preset === 'glitch' && pts.length > 1) {
        const prevX = pts[pts.length - 1][0];
        pts.push([prevX, y]);
      }
      pts.push([x, y]);
    }
    pts.push([100, 100]);
  } else {
    // 'bottom' or 'center' -> rises from bottom edge
    pts.push([0, 100]);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = t * 100;
      const y = Math.max(8, Math.min(92, midLine + sampleWave(t, i)));
      if (preset === 'glitch' && pts.length > 1) {
        const prevY = pts[pts.length - 1][1];
        pts.push([x, prevY]);
      }
      pts.push([x, y]);
    }
    pts.push([100, 100]);
  }

  const svgPath =
    pts
      .map(([px, py], idx) => `${idx === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`)
      .join(' ') + ' Z';

  return { svgPath, points: pts };
}

/**
 * Computes direction-aware CSS gradient string respecting directional flips (`top`/`bottom`/`left`/`right`/`center`).
 */
export function buildDirectionalCssScrim(design: CarouselSlideDesign): string | undefined {
  const { type, opacity, color } = design.scrim;
  if (type === 'none' || opacity <= 0.01) return undefined;

  const fx = resolveOverlayEffects(design);
  const { r, g, b } = hexToRgb(color);
  const rgba = (a: number) => `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;

  const dir = fx.direction;
  const cssAngle =
    dir === 'top'
      ? 'to top'
      : dir === 'left'
        ? 'to right'
        : dir === 'right'
          ? 'to left'
          : 'to bottom';

  if (type === 'full') return rgba(Math.min(1, opacity * 0.82));
  if (type === 'vignette' || dir === 'center') {
    return `radial-gradient(circle at center, ${rgba(opacity * 0.16)} 22%, ${rgba(Math.min(1, opacity * 0.96))} 100%)`;
  }
  if (type === 'bottom' || type === 'top') {
    return `linear-gradient(${cssAngle}, ${rgba(0)} 22%, ${rgba(Math.min(1, opacity * 0.72))} 58%, ${rgba(Math.min(1, opacity * 1.12))} 100%)`;
  }
  if (type === 'mid-fade-bottom' || type === 'mid-fade-top') {
    return `linear-gradient(${cssAngle}, ${rgba(0)} 22%, ${rgba(opacity * 0.42)} 38%, ${rgba(opacity * 0.92)} 52%, ${rgba(opacity)} 64%, ${rgba(opacity)} 100%)`;
  }
  if (type === 'mid-split-bottom') {
    return `linear-gradient(${cssAngle}, ${rgba(0)} 46%, ${rgba(opacity * 0.52)} 49%, ${rgba(opacity)} 53%, ${rgba(opacity)} 100%)`;
  }
  return undefined;
}

export function applyDisplacementPresetToDesign(
  design: CarouselSlideDesign,
  preset: CarouselDisplacementPreset,
  aspectRatio: CarouselAspectRatio = '4:5'
): CarouselSlideDesign {
  const isWidescreen = aspectRatio === '16:9';
  const anchorTop = preset.overlayEffects.direction === 'top';
  const headlineY = anchorTop ? (isWidescreen ? 26 : 25) : isWidescreen ? 68 : 74;
  const bodyOffset = isWidescreen ? 16 : 12;

  const isLightSurface =
    computeRelativeLuminance(
      hexToRgb(preset.scrimColor).r,
      hexToRgb(preset.scrimColor).g,
      hexToRgb(preset.scrimColor).b
    ) > 0.5;

  return {
    ...design,
    backgroundColor: preset.backgroundColor,
    scrim: {
      type: preset.scrimType,
      color: preset.scrimColor,
      opacity: preset.scrimOpacity,
    },
    overlayEffects: { ...preset.overlayEffects },
    appliedPresetId: preset.id,
    textLayers: design.textLayers.map((layer) => {
      const nextColor = layer.role === 'headline' ? preset.primaryText : preset.secondaryText;
      const nextY =
        layer.role === 'headline'
          ? headlineY
          : layer.role === 'body'
            ? Math.min(90, headlineY + bodyOffset)
            : layer.y;
      return {
        ...layer,
        y: nextY,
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

export function resetDesignOverlayEffects(
  design: CarouselSlideDesign
): CarouselSlideDesign {
  const nextScrimType = syncScrimTypeWithDirection(design.scrim.type, 'bottom');
  const nextDesign: CarouselSlideDesign = {
    ...design,
    scrim: {
      ...design.scrim,
      type: nextScrimType,
    },
    overlayEffects: { ...ZERO_STATE_OVERLAY_EFFECTS },
  };
  if (nextDesign.appliedPresetId?.startsWith('disp-')) {
    const { appliedPresetId: _removed, ...rest } = nextDesign;
    return rest;
  }
  return nextDesign;
}

export function buildCssImageFilter(adj?: CarouselImageAdjustments): string | undefined {
  if (!adj) return undefined;
  const parts: string[] = [];
  if (Math.abs(adj.brightness - 100) >= 1) parts.push(`brightness(${adj.brightness}%)`);
  if (Math.abs(adj.contrast - 100) >= 1) parts.push(`contrast(${adj.contrast}%)`);
  if (Math.abs(adj.saturation - 100) >= 1) parts.push(`saturate(${adj.saturation}%)`);
  if (adj.blur > 0.05) parts.push(`blur(${adj.blur}px)`);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

export function stepPhotoZoom(currentZoom: number, delta: number): number {
  const next = Math.round((currentZoom + delta) * 100) / 100;
  return Math.max(1, Math.min(2, next));
}

export function nudgePhotoPan(
  panX: number,
  panY: number,
  dx: number,
  dy: number
): { photoPanX: number; photoPanY: number } {
  return {
    photoPanX: Math.max(-50, Math.min(50, Math.round(panX + dx))),
    photoPanY: Math.max(-50, Math.min(50, Math.round(panY + dy))),
  };
}

export interface PhotoPanSnapResult {
  photoPanX: number;
  photoPanY: number;
  snappedX: number | null;
  snappedY: number | null;
  labelX: string | null;
  labelY: string | null;
}

const PHOTO_PAN_SNAP_TARGETS: readonly { pan: number; guidePct: number; label: string }[] = [
  { pan: 0, guidePct: 50, label: 'Center' },
  { pan: 17, guidePct: 33.3, label: '1/3' },
  { pan: -17, guidePct: 66.7, label: '2/3' },
  { pan: 38, guidePct: 12, label: 'Safe' },
  { pan: -38, guidePct: 88, label: 'Safe' },
];

export function snapPhotoPanWithGuides(
  rawPanX: number,
  rawPanY: number,
  snapEnabled = true,
  threshold = 3.5
): PhotoPanSnapResult {
  let panX = Math.max(-50, Math.min(50, Number.isFinite(rawPanX) ? rawPanX : 0));
  let panY = Math.max(-50, Math.min(50, Number.isFinite(rawPanY) ? rawPanY : 0));
  let snappedX: number | null = null;
  let snappedY: number | null = null;
  let labelX: string | null = null;
  let labelY: string | null = null;

  if (snapEnabled) {
    for (const target of PHOTO_PAN_SNAP_TARGETS) {
      if (Math.abs(panX - target.pan) <= threshold) {
        panX = target.pan;
        snappedX = target.guidePct;
        labelX = target.label;
        break;
      }
    }
    for (const target of PHOTO_PAN_SNAP_TARGETS) {
      if (Math.abs(panY - target.pan) <= threshold) {
        panY = target.pan;
        snappedY = target.guidePct;
        labelY = target.label;
        break;
      }
    }
  }

  return {
    photoPanX: Math.round(panX),
    photoPanY: Math.round(panY),
    snappedX,
    snappedY,
    labelX,
    labelY,
  };
}

export function batchApplyOverlayEffectsToSlides(
  slides: readonly CarouselSlide[],
  sourceDesign: CarouselSlideDesign,
  aspectRatio: CarouselAspectRatio = '4:5'
): CarouselSlide[] {
  const effects = resolveOverlayEffects(sourceDesign);
  const sourcePresetId = sourceDesign.appliedPresetId;

  return slides.map((slide, idx) => {
    const base = slide.design
      ? sanitizeSlideDesign(slide.design, slide, idx, slides.length)
      : buildDefaultSlideDesign(
          slide,
          BUILT_IN_CAROUSEL_STYLE_REFS[0],
          idx,
          slides.length,
          aspectRatio
        );

    const nextDesign: CarouselSlideDesign = {
      ...base,
      scrim: { ...sourceDesign.scrim },
      overlayEffects: { ...effects },
    };

    if (sourcePresetId && sourcePresetId.startsWith('disp-')) {
      nextDesign.appliedPresetId = sourcePresetId;
    } else if (
      effects.displacementPreset === 'none' &&
      effects.displacementIntensity === 0 &&
      nextDesign.appliedPresetId?.startsWith('disp-')
    ) {
      delete nextDesign.appliedPresetId;
    }

    return {
      ...slide,
      design: nextDesign,
    };
  });
}
