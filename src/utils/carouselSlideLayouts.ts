import type {
  CarouselAspectRatio,
  CarouselFrameStyle,
  CarouselScrimType,
  CarouselSlideDesign,
  CarouselTextAlign,
  CarouselTextBackdrop,
  CarouselTextEffect,
  CarouselTextLayer,
  CarouselTextTransform,
} from './carouselPhotoUtils';
import { sanitizeSlideDesign } from './carouselPhotoUtils';

export type CarouselSlideLayoutCategory = 'story' | 'lists' | 'compare' | 'data' | 'cta';

export type CarouselSlideLayoutPreviewKind =
  | 'hero-quote'
  | 'step-list'
  | 'comparison-table'
  | 'stat-spotlight'
  | 'checklist'
  | 'myth-vs-reality'
  | 'editorial-cover'
  | 'cta-card';

export interface CarouselSlideLayoutBlueprint {
  id: string;
  name: string;
  category: CarouselSlideLayoutCategory;
  badgeLabel: string;
  tagline: string;
  previewKind: CarouselSlideLayoutPreviewKind;
  scrimType: CarouselScrimType;
  scrimColor: string;
  scrimOpacity: number;
  backgroundColor: string;
  frameStyle: CarouselFrameStyle;
  filmGrain: number;
  accentHex: string;
}

export interface ApplySlideLayoutOptions {
  /**
   * When true (default), preserves the slide's existing headline/body copy and adapts it
   * into the chosen layout's slots; when false, seeds structured placeholder copy for the layout.
   */
  preserveCopy?: boolean;
  aspectRatio?: CarouselAspectRatio;
  slideIndex?: number;
  totalSlides?: number;
}

export const CAROUSEL_SLIDE_LAYOUT_CATEGORIES: readonly {
  id: 'all' | CarouselSlideLayoutCategory;
  label: string;
}[] = [
  { id: 'all', label: 'All' },
  { id: 'story', label: 'Story' },
  { id: 'lists', label: 'Lists' },
  { id: 'compare', label: 'Compare' },
  { id: 'data', label: 'Data' },
  { id: 'cta', label: 'CTA' },
];

export const CAROUSEL_SLIDE_LAYOUTS: readonly CarouselSlideLayoutBlueprint[] = [
  {
    id: 'layout-hero-quote',
    name: 'Hero Quote',
    category: 'story',
    badgeLabel: 'Quote',
    tagline: 'Centered editorial pull-quote with serif italic drama & clean attribution line',
    previewKind: 'hero-quote',
    scrimType: 'vignette',
    scrimColor: '#070B0E',
    scrimOpacity: 0.68,
    backgroundColor: '#070B0E',
    frameStyle: 'hairline',
    filmGrain: 0.08,
    accentHex: '#F28C28',
  },
  {
    id: 'layout-step-by-step',
    name: 'Step-by-Step List',
    category: 'lists',
    badgeLabel: '3 Steps',
    tagline: 'Bold header over 3 frosted numbered breakdown cards spaced cleanly down the frame',
    previewKind: 'step-list',
    scrimType: 'full',
    scrimColor: '#070B0E',
    scrimOpacity: 0.56,
    backgroundColor: '#070B0E',
    frameStyle: 'none',
    filmGrain: 0.05,
    accentHex: '#2BB3C0',
  },
  {
    id: 'layout-comparison-table',
    name: 'Comparison Table',
    category: 'compare',
    badgeLabel: '2 Cols',
    tagline: 'Side-by-side Before vs After / Avoid vs Do This columns with aligned frosted cards',
    previewKind: 'comparison-table',
    scrimType: 'full',
    scrimColor: '#070B0E',
    scrimOpacity: 0.62,
    backgroundColor: '#070B0E',
    frameStyle: 'none',
    filmGrain: 0.04,
    accentHex: '#2BB3C0',
  },
  {
    id: 'layout-stat-spotlight',
    name: 'Stat Spotlight',
    category: 'data',
    badgeLabel: 'Metric',
    tagline: 'Oversized focal stat paired with a crisp takeaway headline and supporting context',
    previewKind: 'stat-spotlight',
    scrimType: 'vignette',
    scrimColor: '#070B0E',
    scrimOpacity: 0.66,
    backgroundColor: '#070B0E',
    frameStyle: 'none',
    filmGrain: 0.06,
    accentHex: '#F28C28',
  },
  {
    id: 'layout-action-checklist',
    name: 'Action Checklist',
    category: 'lists',
    badgeLabel: 'Checklist',
    tagline: 'Scannable checkmark card built for save-worthy pre-shoot & editing recipes',
    previewKind: 'checklist',
    scrimType: 'full',
    scrimColor: '#070B0E',
    scrimOpacity: 0.54,
    backgroundColor: '#070B0E',
    frameStyle: 'hairline',
    filmGrain: 0.05,
    accentHex: '#34D399',
  },
  {
    id: 'layout-myth-vs-reality',
    name: 'Myth vs Reality',
    category: 'compare',
    badgeLabel: 'Contrast',
    tagline: 'Stacked upper Myth block vs lower highlighted Reality fix for contrarian hooks',
    previewKind: 'myth-vs-reality',
    scrimType: 'full',
    scrimColor: '#070B0E',
    scrimOpacity: 0.6,
    backgroundColor: '#070B0E',
    frameStyle: 'none',
    filmGrain: 0.05,
    accentHex: '#F28C28',
  },
  {
    id: 'layout-editorial-cover',
    name: 'Editorial Cover',
    category: 'story',
    badgeLabel: 'Cover',
    tagline: 'Open upper photo canvas with bottom-left magazine serif headline & tight subline',
    previewKind: 'editorial-cover',
    scrimType: 'bottom',
    scrimColor: '#070B0E',
    scrimOpacity: 0.78,
    backgroundColor: '#070B0E',
    frameStyle: 'hairline',
    filmGrain: 0.08,
    accentHex: '#F28C28',
  },
  {
    id: 'layout-cta-card',
    name: 'Save & Follow CTA',
    category: 'cta',
    badgeLabel: 'Closer',
    tagline: 'High-conversion closing slide with centered pitch and bold solid action bar',
    previewKind: 'cta-card',
    scrimType: 'vignette',
    scrimColor: '#070B0E',
    scrimOpacity: 0.72,
    backgroundColor: '#070B0E',
    frameStyle: 'hairline',
    filmGrain: 0.06,
    accentHex: '#F28C28',
  },
];

interface LayerDraft {
  idSuffix: string;
  role: 'headline' | 'body' | 'custom';
  text: string;
  x: number;
  y: number;
  maxWidth: number;
  fontFamily: string;
  accentFontFamily?: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing?: number;
  align: CarouselTextAlign;
  textTransform?: CarouselTextTransform;
  italic?: boolean;
  color: string;
  accentColor: string;
  shadowStrength?: number;
  backdrop?: CarouselTextBackdrop;
  backdropColor?: string;
  textEffect?: CarouselTextEffect;
  effectColor?: string;
  effectStrength?: number;
}

function toTextLayer(slideNumber: number, draft: LayerDraft): CarouselTextLayer {
  return {
    id: `layout-l-${slideNumber}-${draft.idSuffix}`,
    role: draft.role,
    text: draft.text,
    x: draft.x,
    y: draft.y,
    maxWidth: draft.maxWidth,
    fontFamily: draft.fontFamily,
    accentFontFamily: draft.accentFontFamily ?? 'Caveat',
    fontSize: draft.fontSize,
    fontWeight: draft.fontWeight,
    lineHeight: draft.lineHeight,
    letterSpacing: draft.letterSpacing ?? 0,
    align: draft.align,
    textTransform: draft.textTransform ?? 'none',
    italic: Boolean(draft.italic),
    color: draft.color,
    accentColor: draft.accentColor,
    shadowStrength: draft.shadowStrength ?? 0.45,
    backdrop: draft.backdrop ?? 'none',
    backdropColor: draft.backdropColor ?? '#0B1218',
    ...(draft.textEffect && draft.textEffect !== 'none'
      ? {
          textEffect: draft.textEffect,
          effectColor: draft.effectColor ?? draft.accentColor,
          effectStrength: draft.effectStrength ?? 0.7,
        }
      : {}),
    rotation: 0,
  };
}

function splitCopyIntoItems(raw: string, fallback: [string, string, string]): [string, string, string] {
  const cleaned = raw.replace(/\*/g, '').trim();
  if (!cleaned) return fallback;
  const byLines = cleaned
    .split(/\n+/)
    .map((line) => line.replace(/^(\d+[\.\)\-:\s]+|[•\-✓✗]\s*)/, '').trim())
    .filter(Boolean);
  if (byLines.length >= 3) {
    return [byLines[0].slice(0, 72), byLines[1].slice(0, 72), byLines[2].slice(0, 72)];
  }
  const bySentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (bySentences.length >= 3) {
    return [
      bySentences[0].slice(0, 72),
      bySentences[1].slice(0, 72),
      bySentences[2].slice(0, 72),
    ];
  }
  if (bySentences.length === 2) {
    return [bySentences[0].slice(0, 72), bySentences[1].slice(0, 72), fallback[2]];
  }
  return [cleaned.slice(0, 72), fallback[1], fallback[2]];
}

function readExistingCopy(design: CarouselSlideDesign): { headline: string; body: string } {
  const headlineLayer = design.textLayers.find((l) => l.role === 'headline');
  const bodyLayer = design.textLayers.find((l) => l.role === 'body');
  return {
    headline: headlineLayer?.text?.trim() || '',
    body: bodyLayer?.text?.trim() || '',
  };
}

function buildLayoutLayers(
  layout: CarouselSlideLayoutBlueprint,
  existingHeadline: string,
  existingBody: string,
  preserveCopy: boolean,
  aspectRatio: CarouselAspectRatio,
  slideNumber: number
): CarouselTextLayer[] {
  const isWide = aspectRatio === '16:9';
  const sizeScale = isWide ? 0.84 : 1;
  const s = (px: number) => Math.max(20, Math.round(px * sizeScale));

  switch (layout.id) {
    case 'layout-hero-quote': {
      const rawQuote = preserveCopy && existingHeadline ? existingHeadline : 'Contrast is what makes *ordinary* light feel like cinema.';
      const quoteText =
        rawQuote.startsWith('“') || rawQuote.startsWith('"') ? rawQuote : `“${rawQuote}”`;
      const attribution =
        preserveCopy && existingBody
          ? existingBody.slice(0, 110)
          : '— Frame Note · Protect your shadows before adding light';
      return [
        toTextLayer(slideNumber, {
          idSuffix: 'quote-mark',
          role: 'custom',
          text: '“',
          x: 50,
          y: isWide ? 22 : 24,
          maxWidth: 28,
          fontFamily: 'Playfair Display',
          fontSize: s(112),
          fontWeight: 700,
          lineHeight: 0.95,
          align: 'center',
          color: '#F28C28',
          accentColor: '#F28C28',
          shadowStrength: 0.35,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'headline',
          role: 'headline',
          text: quoteText,
          x: 50,
          y: isWide ? 50 : 50,
          maxWidth: 82,
          fontFamily: 'Playfair Display',
          accentFontFamily: 'Playfair Display',
          fontSize: s(64),
          fontWeight: 600,
          lineHeight: 1.18,
          align: 'center',
          italic: true,
          color: '#F8FAFC',
          accentColor: '#F28C28',
          shadowStrength: 0.65,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'body',
          role: 'body',
          text: attribution,
          x: 50,
          y: isWide ? 79 : 76,
          maxWidth: 74,
          fontFamily: 'DM Sans',
          fontSize: s(28),
          fontWeight: 500,
          lineHeight: 1.38,
          letterSpacing: 0.04,
          align: 'center',
          color: '#CBD5E1',
          accentColor: '#F28C28',
          shadowStrength: 0.45,
        }),
      ];
    }

    case 'layout-step-by-step': {
      const title =
        preserveCopy && existingHeadline ? existingHeadline : '3 Steps to *Moody* Lighting';
      const [step1, step2, step3] = preserveCopy
        ? splitCopyIntoItems(existingBody, [
            'Kill overhead ceiling lights to remove flat shadows.',
            'Place one soft key light 45° off-camera.',
            'Add a warm practical bulb behind your subject.',
          ])
        : [
            'Kill overhead ceiling lights to remove flat shadows.',
            'Place one soft key light 45° off-camera.',
            'Add a warm practical bulb behind your subject.',
          ];
      return [
        toTextLayer(slideNumber, {
          idSuffix: 'headline',
          role: 'headline',
          text: title,
          x: 50,
          y: isWide ? 18 : 17,
          maxWidth: 84,
          fontFamily: 'Oswald',
          accentFontFamily: 'Oswald',
          fontSize: s(62),
          fontWeight: 700,
          lineHeight: 1.06,
          letterSpacing: 0.02,
          align: 'left',
          textTransform: 'uppercase',
          color: '#FFFFFF',
          accentColor: '#2BB3C0',
          shadowStrength: 0.6,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'body',
          role: 'body',
          text: `*01*  ${step1}`,
          x: 50,
          y: isWide ? 42 : 40,
          maxWidth: 84,
          fontFamily: 'DM Sans',
          accentFontFamily: 'JetBrains Mono',
          fontSize: s(30),
          fontWeight: 600,
          lineHeight: 1.32,
          align: 'left',
          color: '#F1F5F9',
          accentColor: '#2BB3C0',
          backdrop: 'frost',
          backdropColor: '#0A131A',
          shadowStrength: 0.25,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'step-2',
          role: 'custom',
          text: `*02*  ${step2}`,
          x: 50,
          y: isWide ? 62 : 60,
          maxWidth: 84,
          fontFamily: 'DM Sans',
          accentFontFamily: 'JetBrains Mono',
          fontSize: s(30),
          fontWeight: 600,
          lineHeight: 1.32,
          align: 'left',
          color: '#F1F5F9',
          accentColor: '#2BB3C0',
          backdrop: 'frost',
          backdropColor: '#0A131A',
          shadowStrength: 0.25,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'step-3',
          role: 'custom',
          text: `*03*  ${step3}`,
          x: 50,
          y: isWide ? 82 : 80,
          maxWidth: 84,
          fontFamily: 'DM Sans',
          accentFontFamily: 'JetBrains Mono',
          fontSize: s(30),
          fontWeight: 600,
          lineHeight: 1.32,
          align: 'left',
          color: '#F1F5F9',
          accentColor: '#2BB3C0',
          backdrop: 'frost',
          backdropColor: '#0A131A',
          shadowStrength: 0.25,
        }),
      ];
    }

    case 'layout-comparison-table': {
      const title =
        preserveCopy && existingHeadline ? existingHeadline : 'Amateur vs *Cinematic* Setup';
      return [
        toTextLayer(slideNumber, {
          idSuffix: 'headline',
          role: 'headline',
          text: title,
          x: 50,
          y: isWide ? 18 : 19,
          maxWidth: 84,
          fontFamily: 'Montserrat',
          accentFontFamily: 'Montserrat',
          fontSize: s(54),
          fontWeight: 800,
          lineHeight: 1.08,
          align: 'center',
          color: '#FFFFFF',
          accentColor: '#2BB3C0',
          shadowStrength: 0.55,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'col-left-hdr',
          role: 'custom',
          text: 'AVOID',
          x: 28,
          y: isWide ? 37 : 37,
          maxWidth: 38,
          fontFamily: 'JetBrains Mono',
          fontSize: s(26),
          fontWeight: 700,
          lineHeight: 1.15,
          letterSpacing: 0.1,
          align: 'center',
          textTransform: 'uppercase',
          color: '#FCA5A5',
          accentColor: '#FCA5A5',
          backdrop: 'solid',
          backdropColor: '#3B1519',
          shadowStrength: 0.15,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'col-right-hdr',
          role: 'custom',
          text: 'DO THIS',
          x: 72,
          y: isWide ? 37 : 37,
          maxWidth: 38,
          fontFamily: 'JetBrains Mono',
          fontSize: s(26),
          fontWeight: 700,
          lineHeight: 1.15,
          letterSpacing: 0.1,
          align: 'center',
          textTransform: 'uppercase',
          color: '#7DE3ED',
          accentColor: '#7DE3ED',
          backdrop: 'solid',
          backdropColor: '#0E2E36',
          shadowStrength: 0.15,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'col-left-body',
          role: 'custom',
          text: '× Slow 5-second intro\n× Vague generic advice\n× No clear closing CTA',
          x: 28,
          y: isWide ? 63 : 56,
          maxWidth: 39,
          fontFamily: 'DM Sans',
          fontSize: s(26),
          fontWeight: 500,
          lineHeight: 1.55,
          align: 'left',
          color: '#E2E8F0',
          accentColor: '#FCA5A5',
          backdrop: 'frost',
          backdropColor: '#171014',
          shadowStrength: 0.2,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'body',
          role: 'body',
          text: '✓ Proof in frame one\n✓ 3 concrete steps\n✓ One save-worthy CTA',
          x: 72,
          y: isWide ? 63 : 56,
          maxWidth: 39,
          fontFamily: 'DM Sans',
          fontSize: s(26),
          fontWeight: 600,
          lineHeight: 1.55,
          align: 'left',
          color: '#F8FAFC',
          accentColor: '#2BB3C0',
          backdrop: 'frost',
          backdropColor: '#0B1E24',
          shadowStrength: 0.2,
        }),
      ];
    }

    case 'layout-stat-spotlight': {
      const headline =
        preserveCopy && existingHeadline
          ? existingHeadline
          : 'Retention jumps when the *first 3 seconds* show contrast';
      const body =
        preserveCopy && existingBody
          ? existingBody.slice(0, 140)
          : 'Lead with your strongest finished frame before breaking down the setup.';
      return [
        toTextLayer(slideNumber, {
          idSuffix: 'stat-num',
          role: 'custom',
          text: '84%',
          x: 50,
          y: isWide ? 30 : 30,
          maxWidth: 70,
          fontFamily: 'Anton',
          fontSize: s(126),
          fontWeight: 700,
          lineHeight: 0.96,
          letterSpacing: 0.02,
          align: 'center',
          color: '#F28C28',
          accentColor: '#F28C28',
          shadowStrength: 0.65,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'headline',
          role: 'headline',
          text: headline,
          x: 50,
          y: isWide ? 60 : 57,
          maxWidth: 82,
          fontFamily: 'Montserrat',
          accentFontFamily: 'Montserrat',
          fontSize: s(48),
          fontWeight: 700,
          lineHeight: 1.15,
          align: 'center',
          color: '#FFFFFF',
          accentColor: '#F28C28',
          shadowStrength: 0.55,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'body',
          role: 'body',
          text: body,
          x: 50,
          y: isWide ? 82 : 78,
          maxWidth: 78,
          fontFamily: 'DM Sans',
          fontSize: s(28),
          fontWeight: 500,
          lineHeight: 1.4,
          align: 'center',
          color: '#CBD5E1',
          accentColor: '#F28C28',
          shadowStrength: 0.45,
        }),
      ];
    }

    case 'layout-action-checklist': {
      const title =
        preserveCopy && existingHeadline ? existingHeadline : 'Pre-Publish *Checklist*';
      const [c1, c2, c3] = preserveCopy
        ? splitCopyIntoItems(existingBody, [
            'Open with visual proof in seconds 0–3',
            'Cut every filler sentence that slows pacing',
            'Close with one save-worthy CTA',
          ])
        : [
            'Open with visual proof in seconds 0–3',
            'Cut every filler sentence that slows pacing',
            'Close with one save-worthy CTA',
          ];
      return [
        toTextLayer(slideNumber, {
          idSuffix: 'headline',
          role: 'headline',
          text: title,
          x: 50,
          y: isWide ? 20 : 21,
          maxWidth: 82,
          fontFamily: 'Space Grotesk',
          accentFontFamily: 'Space Grotesk',
          fontSize: s(60),
          fontWeight: 700,
          lineHeight: 1.08,
          align: 'left',
          color: '#FFFFFF',
          accentColor: '#34D399',
          shadowStrength: 0.55,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'body',
          role: 'body',
          text: `*✓*  ${c1}\n*✓*  ${c2}\n*✓*  ${c3}`,
          x: 50,
          y: isWide ? 58 : 56,
          maxWidth: 84,
          fontFamily: 'DM Sans',
          accentFontFamily: 'JetBrains Mono',
          fontSize: s(32),
          fontWeight: 500,
          lineHeight: 1.62,
          align: 'left',
          color: '#F1F5F9',
          accentColor: '#34D399',
          backdrop: 'frost',
          backdropColor: '#0A1519',
          shadowStrength: 0.25,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'tip',
          role: 'custom',
          text: 'SAVE THIS BEFORE YOUR NEXT SHOOT',
          x: 50,
          y: isWide ? 85 : 83,
          maxWidth: 80,
          fontFamily: 'JetBrains Mono',
          fontSize: s(22),
          fontWeight: 600,
          lineHeight: 1.2,
          letterSpacing: 0.1,
          align: 'left',
          textTransform: 'uppercase',
          color: '#6EE7B7',
          accentColor: '#34D399',
          shadowStrength: 0.4,
        }),
      ];
    }

    case 'layout-myth-vs-reality': {
      const title =
        preserveCopy && existingHeadline ? existingHeadline : 'Stop Believing This *Myth*';
      const [mythText, realityText] = preserveCopy
        ? splitCopyIntoItems(existingBody, [
            'You need a $3,000 cinema camera to get moody, sharp footage.',
            'One controlled light + dark background beats expensive gear every time.',
            '',
          ])
        : [
            'You need a $3,000 cinema camera to get moody, sharp footage.',
            'One controlled light + dark background beats expensive gear every time.',
          ];
      return [
        toTextLayer(slideNumber, {
          idSuffix: 'headline',
          role: 'headline',
          text: title,
          x: 50,
          y: isWide ? 16 : 16,
          maxWidth: 84,
          fontFamily: 'Barlow Condensed',
          accentFontFamily: 'Barlow Condensed',
          fontSize: s(66),
          fontWeight: 700,
          lineHeight: 1.04,
          letterSpacing: 0.02,
          align: 'left',
          textTransform: 'uppercase',
          color: '#FFFFFF',
          accentColor: '#F28C28',
          shadowStrength: 0.6,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'myth-box',
          role: 'custom',
          text: `*MYTH:*\n${mythText}`,
          x: 50,
          y: isWide ? 44 : 42,
          maxWidth: 84,
          fontFamily: 'DM Sans',
          accentFontFamily: 'JetBrains Mono',
          fontSize: s(30),
          fontWeight: 500,
          lineHeight: 1.4,
          align: 'left',
          color: '#E2E8F0',
          accentColor: '#FCA5A5',
          backdrop: 'frost',
          backdropColor: '#1E1115',
          shadowStrength: 0.25,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'body',
          role: 'body',
          text: `*REALITY:*\n${realityText}`,
          x: 50,
          y: isWide ? 74 : 71,
          maxWidth: 84,
          fontFamily: 'DM Sans',
          accentFontFamily: 'JetBrains Mono',
          fontSize: s(30),
          fontWeight: 600,
          lineHeight: 1.4,
          align: 'left',
          color: '#FFFFFF',
          accentColor: '#F28C28',
          backdrop: 'solid',
          backdropColor: '#13212A',
          shadowStrength: 0.25,
        }),
      ];
    }

    case 'layout-editorial-cover': {
      const headline =
        preserveCopy && existingHeadline
          ? existingHeadline
          : 'How Solo Shoots Built My *Visual* Voice';
      const body =
        preserveCopy && existingBody
          ? existingBody.slice(0, 120)
          : 'Swipe through the 5 darkroom rules I still use on every set →';
      return [
        toTextLayer(slideNumber, {
          idSuffix: 'headline',
          role: 'headline',
          text: headline,
          x: 50,
          y: isWide ? 64 : 68,
          maxWidth: 84,
          fontFamily: 'Fraunces',
          accentFontFamily: 'Playfair Display',
          fontSize: s(74),
          fontWeight: 700,
          lineHeight: 1.06,
          letterSpacing: -0.02,
          align: 'left',
          color: '#FFFFFF',
          accentColor: '#F28C28',
          shadowStrength: 0.72,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'body',
          role: 'body',
          text: body,
          x: 50,
          y: isWide ? 85 : 85,
          maxWidth: 84,
          fontFamily: 'DM Sans',
          fontSize: s(28),
          fontWeight: 500,
          lineHeight: 1.38,
          align: 'left',
          color: '#CBD5E1',
          accentColor: '#F28C28',
          shadowStrength: 0.55,
        }),
      ];
    }

    case 'layout-cta-card':
    default: {
      const headline =
        preserveCopy && existingHeadline
          ? existingHeadline
          : 'Want the Full *Lighting* Breakdown?';
      const body =
        preserveCopy && existingBody
          ? existingBody.slice(0, 140)
          : 'Bookmark this carousel so you can pull up the checklist before your next shoot.';
      return [
        toTextLayer(slideNumber, {
          idSuffix: 'headline',
          role: 'headline',
          text: headline,
          x: 50,
          y: isWide ? 36 : 38,
          maxWidth: 80,
          fontFamily: 'Montserrat',
          accentFontFamily: 'Montserrat',
          fontSize: s(60),
          fontWeight: 800,
          lineHeight: 1.1,
          align: 'center',
          color: '#FFFFFF',
          accentColor: '#F28C28',
          shadowStrength: 0.6,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'body',
          role: 'body',
          text: body,
          x: 50,
          y: isWide ? 60 : 58,
          maxWidth: 76,
          fontFamily: 'DM Sans',
          fontSize: s(30),
          fontWeight: 500,
          lineHeight: 1.42,
          align: 'center',
          color: '#D7E2E7',
          accentColor: '#F28C28',
          shadowStrength: 0.45,
        }),
        toTextLayer(slideNumber, {
          idSuffix: 'cta-pill',
          role: 'custom',
          text: 'SAVE & FOLLOW FOR MORE →',
          x: 50,
          y: isWide ? 80 : 76,
          maxWidth: 72,
          fontFamily: 'JetBrains Mono',
          fontSize: s(26),
          fontWeight: 700,
          lineHeight: 1.2,
          letterSpacing: 0.08,
          align: 'center',
          textTransform: 'uppercase',
          color: '#070B0E',
          accentColor: '#070B0E',
          backdrop: 'solid',
          backdropColor: '#F28C28',
          shadowStrength: 0,
        }),
      ];
    }
  }
}

/**
 * Applies a pre-designed slide layout blueprint to any CarouselSlideDesign while preserving
 * the slide's uploaded photo, framing (pan/zoom/panoramic), badges, and protected zones.
 */
export function applySlideLayoutToDesign(
  design: CarouselSlideDesign,
  layout: CarouselSlideLayoutBlueprint,
  options: ApplySlideLayoutOptions = {}
): CarouselSlideDesign {
  const preserveCopy = options.preserveCopy ?? true;
  const aspectRatio = options.aspectRatio ?? '4:5';
  const slideIndex = options.slideIndex ?? 0;
  const totalSlides = options.totalSlides ?? 7;
  const slideNumber = slideIndex + 1;

  const { headline, body } = readExistingCopy(design);
  const textLayers = buildLayoutLayers(
    layout,
    headline,
    body,
    preserveCopy,
    aspectRatio,
    slideNumber
  );

  const nextDesign: CarouselSlideDesign = {
    ...design,
    backgroundColor: layout.backgroundColor,
    scrim: {
      type: layout.scrimType,
      color: layout.scrimColor,
      opacity: layout.scrimOpacity,
    },
    frameStyle: layout.frameStyle,
    filmGrain: layout.filmGrain,
    appliedPresetId: layout.id,
    textLayers,
  };

  return sanitizeSlideDesign(
    nextDesign,
    {
      headline: textLayers.find((l) => l.role === 'headline')?.text || headline,
      bodyCopy: textLayers.find((l) => l.role === 'body')?.text || body,
      role: `Slide ${slideNumber}`,
      slideNumber,
    },
    slideIndex,
    totalSlides
  );
}
