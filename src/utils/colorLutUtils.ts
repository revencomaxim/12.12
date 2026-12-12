export interface RgbTriplet {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
}

export interface ColorDnaProfile {
  name: string;
  shadows: RgbTriplet;
  midtones: RgbTriplet;
  highlights: RgbTriplet;
  shadowsHex: string;
  midtonesHex: string;
  highlightsHex: string;
  contrast: number; // 0.7..1.6
  saturation: number; // 0.0..1.8
  warmth: number; // -40..40
  halation: number; // 0..100
  grain: number; // 0..100
  fadeBlacks: number; // 0..35
  histogram: number[]; // 16 bins normalized 0..100
}

export interface FilmEmulationPreset {
  id: string;
  name: string;
  stockCode: string;
  description: string;
  dna: Omit<ColorDnaProfile, 'name' | 'histogram'>;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function rgbToHex({ r, g, b }: RgbTriplet): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export const FILM_EMULATION_PRESETS: FilmEmulationPreset[] = [
  {
    id: 'kodak-2383',
    name: 'Kodak 2383 Print',
    stockCode: '2383 D65',
    description: 'Deep teal shadows, sculpted warm highlights, theatrical S-curve.',
    dna: {
      shadows: { r: 22, g: 48, b: 58 },
      midtones: { r: 126, g: 122, b: 118 },
      highlights: { r: 246, g: 224, b: 194 },
      shadowsHex: '#16303A',
      midtonesHex: '#7E7A76',
      highlightsHex: '#F6E0C2',
      contrast: 1.22,
      saturation: 1.08,
      warmth: 10,
      halation: 28,
      grain: 24,
      fadeBlacks: 8,
    },
  },
  {
    id: 'cinestill-800t',
    name: 'CineStill 800T',
    stockCode: '800T HALO',
    description: 'Tungsten cyan shadows with red-amber highlight halation.',
    dna: {
      shadows: { r: 16, g: 42, b: 56 },
      midtones: { r: 110, g: 126, b: 134 },
      highlights: { r: 255, g: 205, b: 175 },
      shadowsHex: '#102A38',
      midtonesHex: '#6E7E86',
      highlightsHex: '#FFCDAA',
      contrast: 1.18,
      saturation: 1.12,
      warmth: -14,
      halation: 64,
      grain: 38,
      fadeBlacks: 12,
    },
  },
  {
    id: 'a24-steel',
    name: 'A24 Cold Steel',
    stockCode: 'STEEL 400',
    description: 'Muted slate midtones, crisp silver highlights, restrained chroma.',
    dna: {
      shadows: { r: 18, g: 26, b: 34 },
      midtones: { r: 112, g: 118, b: 124 },
      highlights: { r: 228, g: 234, b: 238 },
      shadowsHex: '#121A22',
      midtonesHex: '#70767C',
      highlightsHex: '#E4EAEE',
      contrast: 1.16,
      saturation: 0.72,
      warmth: -18,
      halation: 14,
      grain: 28,
      fadeBlacks: 14,
    },
  },
  {
    id: 'portra-400',
    name: 'Portra 400 Warm',
    stockCode: 'PORTRA',
    description: 'Creamy golden skin tones, soft lifted matte blacks.',
    dna: {
      shadows: { r: 44, g: 38, b: 36 },
      midtones: { r: 146, g: 134, b: 120 },
      highlights: { r: 252, g: 238, b: 214 },
      shadowsHex: '#2C2624',
      midtonesHex: '#928678',
      highlightsHex: '#FCECD6',
      contrast: 1.04,
      saturation: 0.96,
      warmth: 22,
      halation: 18,
      grain: 22,
      fadeBlacks: 18,
    },
  },
  {
    id: 'trix-400',
    name: 'Tri-X 400 Noir',
    stockCode: 'TRI-X B&W',
    description: 'High-grit monochrome silver halide contrast & heavy grain.',
    dna: {
      shadows: { r: 14, g: 14, b: 15 },
      midtones: { r: 118, g: 118, b: 118 },
      highlights: { r: 244, g: 244, b: 240 },
      shadowsHex: '#0E0E0F',
      midtonesHex: '#767676',
      highlightsHex: '#F4F4F0',
      contrast: 1.34,
      saturation: 0,
      warmth: 0,
      halation: 10,
      grain: 52,
      fadeBlacks: 10,
    },
  },
];

/**
 * Extracts Shadow / Midtone / Highlight Color DNA + 16-bin luminance histogram from RGBA pixel data.
 */
export function extractColorDnaFromPixels(
  rgba: Uint8ClampedArray,
  name = 'Extracted Film Look'
): ColorDnaProfile {
  let sR = 0, sG = 0, sB = 0, sCount = 0;
  let mR = 0, mG = 0, mB = 0, mCount = 0;
  let hR = 0, hG = 0, hB = 0, hCount = 0;
  let satSum = 0;
  let lumaSqSum = 0;
  let lumaSum = 0;
  let pixelCount = 0;
  const bins = new Array<number>(16).fill(0);

  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a < 128) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const binIdx = clamp(Math.floor((luma / 256) * 16), 0, 15);
    bins[binIdx] += 1;

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
    satSum += sat;
    lumaSum += luma;
    lumaSqSum += luma * luma;
    pixelCount += 1;

    if (luma < 85) {
      sR += r; sG += g; sB += b; sCount += 1;
    } else if (luma < 175) {
      mR += r; mG += g; mB += b; mCount += 1;
    } else {
      hR += r; hG += g; hB += b; hCount += 1;
    }
  }

  const safeDiv = (sum: number, count: number, fallback: number) =>
    count > 0 ? Math.round(sum / count) : fallback;

  const shadows: RgbTriplet = {
    r: safeDiv(sR, sCount, 24),
    g: safeDiv(sG, sCount, 32),
    b: safeDiv(sB, sCount, 40),
  };
  const midtones: RgbTriplet = {
    r: safeDiv(mR, mCount, 124),
    g: safeDiv(mG, mCount, 124),
    b: safeDiv(mB, mCount, 124),
  };
  const highlights: RgbTriplet = {
    r: safeDiv(hR, hCount, 236),
    g: safeDiv(hG, hCount, 228),
    b: safeDiv(hB, hCount, 214),
  };

  const meanLuma = pixelCount > 0 ? lumaSum / pixelCount : 128;
  const variance = pixelCount > 0 ? Math.max(0, lumaSqSum / pixelCount - meanLuma * meanLuma) : 2500;
  const stdDev = Math.sqrt(variance);
  const contrast = Number(clamp(0.85 + (stdDev / 95) * 0.55, 0.85, 1.45).toFixed(2));

  const avgSat = pixelCount > 0 ? satSum / pixelCount : 0.35;
  const saturation = Number(clamp(avgSat * 2.4, 0, 1.45).toFixed(2));

  const warmthRaw = ((highlights.r - highlights.b) * 0.5 + (midtones.r - midtones.b) * 0.5) * 0.45;
  const warmth = Math.round(clamp(warmthRaw, -35, 35));

  const maxBin = Math.max(1, ...bins);
  const histogram = bins.map((v) => Math.round((v / maxBin) * 100));

  const minLumaPresent = bins.findIndex((b) => b > maxBin * 0.02);
  const fadeBlacks = clamp(minLumaPresent * 3, 4, 24);

  return {
    name,
    shadows,
    midtones,
    highlights,
    shadowsHex: rgbToHex(shadows),
    midtonesHex: rgbToHex(midtones),
    highlightsHex: rgbToHex(highlights),
    contrast,
    saturation,
    warmth,
    halation: warmth > 8 ? 30 : 18,
    grain: 24,
    fadeBlacks,
    histogram,
  };
}

/**
 * Applies a ColorDnaProfile tonal & color-wheel transform to a single normalized RGB triplet [0..1].
 */
export function transformRgbWithColorDna(
  rIn: number,
  gIn: number,
  bIn: number,
  dna: Pick<ColorDnaProfile, 'shadows' | 'midtones' | 'highlights' | 'contrast' | 'saturation' | 'warmth' | 'fadeBlacks'>
): [number, number, number] {
  // 1. Filmic S-curve contrast + faded blacks
  const lift = dna.fadeBlacks / 255;
  const applyCurve = (v: number) => {
    const centered = (v - 0.5) * dna.contrast + 0.5;
    return clamp(lift + centered * (1 - lift * 0.85), 0, 1);
  };

  let r = applyCurve(rIn);
  let g = applyCurve(gIn);
  let b = applyCurve(bIn);

  // 2. Shadow / Midtone / Highlight 3-way color wheel tinting
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const wShadow = Math.pow(clamp(1 - luma * 1.5, 0, 1), 1.6);
  const wHigh = Math.pow(clamp((luma - 0.35) * 1.55, 0, 1), 1.6);
  const wMid = clamp(1 - Math.abs(luma - 0.5) * 2, 0, 1);

  const tintOffset = (triplet: RgbTriplet): [number, number, number] => {
    const avg = (triplet.r + triplet.g + triplet.b) / 3;
    return [(triplet.r - avg) / 255, (triplet.g - avg) / 255, (triplet.b - avg) / 255];
  };

  const [sR, sG, sB] = tintOffset(dna.shadows);
  const [mR, mG, mB] = tintOffset(dna.midtones);
  const [hR, hG, hB] = tintOffset(dna.highlights);

  const wheelStrength = 0.55;
  r += (sR * wShadow + mR * wMid * 0.5 + hR * wHigh) * wheelStrength;
  g += (sG * wShadow + mG * wMid * 0.5 + hG * wHigh) * wheelStrength;
  b += (sB * wShadow + mB * wMid * 0.5 + hB * wHigh) * wheelStrength;

  // 3. Warmth shift
  const wShift = (dna.warmth / 100) * 0.14;
  r += wShift;
  b -= wShift;

  // 4. Saturation
  const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  r = clamp(gray + (r - gray) * dna.saturation, 0, 1);
  g = clamp(gray + (g - gray) * dna.saturation, 0, 1);
  b = clamp(gray + (b - gray) * dna.saturation, 0, 1);

  return [r, g, b];
}

/**
 * Generates an industry-standard Adobe/DaVinci Resolve `.cube` 3D LUT file (default 17x17x17 = 4913 entries).
 */
export function generateCube3DLut(
  dna: Pick<ColorDnaProfile, 'name' | 'shadows' | 'midtones' | 'highlights' | 'contrast' | 'saturation' | 'warmth' | 'fadeBlacks'>,
  size = 17
): string {
  const safeSize = clamp(Math.round(size), 9, 33);
  const safeName = (dna.name || 'YouTuMax Look').replace(/["\r\n]/g, '').slice(0, 64);
  const lines: string[] = [
    `# Generated by YouTuMax Color DNA Engine`,
    `TITLE "${safeName}"`,
    `LUT_3D_SIZE ${safeSize}`,
    `DOMAIN_MIN 0.0 0.0 0.0`,
    `DOMAIN_MAX 1.0 1.0 1.0`,
    '',
  ];

  const denom = safeSize - 1;
  // Standard .cube order: Red varies fastest, then Green, then Blue
  for (let bi = 0; bi < safeSize; bi++) {
    const bIn = bi / denom;
    for (let gi = 0; gi < safeSize; gi++) {
      const gIn = gi / denom;
      for (let ri = 0; ri < safeSize; ri++) {
        const rIn = ri / denom;
        const [rOut, gOut, bOut] = transformRgbWithColorDna(rIn, gIn, bIn, dna);
        lines.push(`${rOut.toFixed(6)} ${gOut.toFixed(6)} ${bOut.toFixed(6)}`);
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Maps a ColorDnaProfile onto the Carousel Photo Designer's ImageAdjustments + film overlay values.
 */
export function colorDnaToCarouselAdjustments(dna: ColorDnaProfile): {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  vignette: number;
  grain: number;
  halation: number;
  shadowTint: string;
  highlightTint: string;
} {
  return {
    brightness: clamp(Math.round(100 - dna.fadeBlacks * 0.25), 80, 120),
    contrast: clamp(Math.round(dna.contrast * 100), 70, 160),
    saturation: clamp(Math.round(dna.saturation * 100), 0, 175),
    warmth: clamp(Math.round(dna.warmth), -40, 40),
    vignette: clamp(Math.round(22 + dna.fadeBlacks * 0.8), 10, 65),
    grain: clamp(Math.round(dna.grain), 0, 100),
    halation: clamp(Math.round(dna.halation), 0, 100),
    shadowTint: dna.shadowsHex,
    highlightTint: dna.highlightsHex,
  };
}

/**
 * Applies pixel-level Film Emulation (3-way Color DNA + organic highlight halation + 16mm grain)
 * onto a 2D Canvas context so PNG/ZIP/Video exports match the live cinema look.
 */
export function applyFilmEmulationToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dna: Pick<ColorDnaProfile, 'shadows' | 'midtones' | 'highlights' | 'contrast' | 'saturation' | 'warmth' | 'fadeBlacks' | 'grain' | 'halation'>,
  strength = 0.85
): void {
  const s = clamp(strength, 0, 1);
  if (s <= 0.01) return;

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const grainAmp = (dna.grain / 100) * 26 * s;
  const haloAmp = (dna.halation / 100) * 0.32 * s;
  let seed = 1337;

  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646 - 0.5;
  };

  for (let i = 0; i < data.length; i += 4) {
    const r0 = data[i] / 255;
    const g0 = data[i + 1] / 255;
    const b0 = data[i + 2] / 255;
    const [rT, gT, bT] = transformRgbWithColorDna(r0, g0, b0, dna);

    let r = (r0 * (1 - s) + rT * s) * 255;
    let g = (g0 * (1 - s) + gT * s) * 255;
    let b = (b0 * (1 - s) + bT * s) * 255;

    // Subtle red-orange highlight halation bloom
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (haloAmp > 0 && luma > 188) {
      const over = ((luma - 188) / 67) * haloAmp;
      r += over * 68;
      g += over * 22;
      b -= over * 10;
    }

    // Organic monochrome film grain weighted toward midtones
    if (grainAmp > 0.5) {
      const midWeight = 1 - Math.abs(luma / 255 - 0.5) * 1.4;
      const gNoise = nextRand() * grainAmp * Math.max(0.35, midWeight);
      r += gNoise;
      g += gNoise;
      b += gNoise;
    }

    data[i] = clamp(Math.round(r), 0, 255);
    data[i + 1] = clamp(Math.round(g), 0, 255);
    data[i + 2] = clamp(Math.round(b), 0, 255);
  }

  ctx.putImageData(imgData, 0, 0);
}
