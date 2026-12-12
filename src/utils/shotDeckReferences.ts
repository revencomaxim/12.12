import type { CameraMovementKind, LightingMoodTheme, ShotSizeCode } from '../types/script.ts';

export type ShotDeckMoodCategory =
  | 'Teal & Amber'
  | 'Darkroom Warm'
  | 'High-Contrast Noir'
  | 'Soft Daylight'
  | 'Neon Practical';

export interface ShotDeckReferencePlate {
  id: string;
  title: string;
  shotSize: ShotSizeCode;
  lensMm: '24mm' | '35mm' | '50mm' | '85mm';
  cameraMove: CameraMovementKind;
  lightingMood: ShotDeckMoodCategory;
  framingMoodToken: LightingMoodTheme;
  paletteHexes: [string, string, string];
  keyToFillRatio: string;
  lightingRecipe: string;
  directorUseCase: string;
  tags: string[];
  silhouetteKind: 'portrait' | 'macro-dial' | 'overhead-desk' | 'wide-gym' | 'ots-screen' | 'silhouette-walk';
  accentDirection: 'left' | 'right' | 'top' | 'back';
}

export const SHOT_DECK_MOOD_FILTERS: readonly ShotDeckMoodCategory[] = [
  'Teal & Amber',
  'Darkroom Warm',
  'High-Contrast Noir',
  'Soft Daylight',
  'Neon Practical',
] as const;

export const SHOT_DECK_LENS_FILTERS: readonly ('24mm' | '35mm' | '50mm' | '85mm')[] = [
  '24mm',
  '35mm',
  '50mm',
  '85mm',
] as const;

export const SHOT_DECK_SHOT_FILTERS: readonly ShotSizeCode[] = [
  'ECU',
  'CU',
  'MCU',
  'MS',
  'WS',
  'OTS',
  'TOP_DOWN',
] as const;

export const SHOT_DECK_REFERENCES: ShotDeckReferencePlate[] = [
  {
    id: 'ref-darkroom-hook-cu',
    title: 'Darkroom Tungsten Key + Teal Monitor Rim',
    shotSize: 'CU',
    lensMm: '35mm',
    cameraMove: 'Push-In',
    lightingMood: 'Teal & Amber',
    framingMoodToken: 'teal-amber',
    paletteHexes: ['#0A1419', '#2BB3C0', '#F28C28'],
    keyToFillRatio: '4:1',
    lightingRecipe: '5200K softbox key 45° camera-left, 2700K practical bulb back-left, faint teal screen rim.',
    directorUseCase: 'High-retention talking-head hook where authority & warmth balance cleanly.',
    tags: ['talking head', 'hook', 'desk', 'warm practical', 'rim light'],
    silhouetteKind: 'portrait',
    accentDirection: 'left',
  },
  {
    id: 'ref-macro-shutter-ecu',
    title: 'Precision Camera Dial Macro Insert',
    shotSize: 'ECU',
    lensMm: '85mm',
    cameraMove: 'Static',
    lightingMood: 'Darkroom Warm',
    framingMoodToken: 'darkroom-warm',
    paletteHexes: ['#140E0B', '#F28C28', '#D7E2E7'],
    keyToFillRatio: '6:1',
    lightingRecipe: 'Hard side tube light raking across anodized dials with deep matte shadow falloff.',
    directorUseCase: 'Pattern-interrupt B-roll when explaining 1/50 shutter or gear mistakes.',
    tags: ['macro', 'camera gear', 'insert', 'b-roll', 'sharp focus'],
    silhouetteKind: 'macro-dial',
    accentDirection: 'right',
  },
  {
    id: 'ref-overhead-rig-topdown',
    title: 'Top-Down Workbench Rig & Hands Zone',
    shotSize: 'TOP_DOWN',
    lensMm: '35mm',
    cameraMove: 'Static',
    lightingMood: 'High-Contrast Noir',
    framingMoodToken: 'high-contrast',
    paletteHexes: ['#080B0E', '#64748B', '#FBBF24'],
    keyToFillRatio: '5:1',
    lightingRecipe: 'Overhead strip softbox with negative black V-flat bottom edge for crisp surface relief.',
    directorUseCase: 'Step-by-step demonstration, lens swap, or prop breakdown without visual clutter.',
    tags: ['overhead', 'flat lay', 'tutorial', 'hands', 'b-roll'],
    silhouetteKind: 'overhead-desk',
    accentDirection: 'top',
  },
  {
    id: 'ref-gym-window-ws',
    title: 'Daylight Window Architectural Wide',
    shotSize: 'WS',
    lensMm: '24mm',
    cameraMove: 'Slide',
    lightingMood: 'Soft Daylight',
    framingMoodToken: 'clean-daylight',
    paletteHexes: ['#0E1E28', '#94A3B8', '#E2EBEE'],
    keyToFillRatio: '3:1',
    lightingRecipe: 'Single large window source camera-left, zero artificial fill, clean architectural lines.',
    directorUseCase: 'Opening scene setter establishing physical space, scale, and morning energy.',
    tags: ['wide', 'gym', 'window light', 'establishing', 'slider'],
    silhouetteKind: 'wide-gym',
    accentDirection: 'left',
  },
  {
    id: 'ref-ots-timeline-edit',
    title: 'Over-the-Shoulder Monitor Grading Beat',
    shotSize: 'OTS',
    lensMm: '50mm',
    cameraMove: 'Handheld',
    lightingMood: 'Teal & Amber',
    framingMoodToken: 'teal-amber',
    paletteHexes: ['#071014', '#38BDF8', '#F28C28'],
    keyToFillRatio: '4:1',
    lightingRecipe: 'Soft foreground shoulder silhouette against bright color-grading UI + warm desk lamp.',
    directorUseCase: 'Proof beat showing raw-vs-graded timeline transform right in the edit suite.',
    tags: ['ots', 'editing', 'color grade', 'proof', 'screen'],
    silhouetteKind: 'ots-screen',
    accentDirection: 'back',
  },
  {
    id: 'ref-noir-silhouette-ms',
    title: 'Negative-Fill Silhouette Contrast Frame',
    shotSize: 'MS',
    lensMm: '50mm',
    cameraMove: 'Orbit',
    lightingMood: 'High-Contrast Noir',
    framingMoodToken: 'high-contrast',
    paletteHexes: ['#050709', '#CBD5E1', '#F87171'],
    keyToFillRatio: '8:1',
    lightingRecipe: 'Strong 6000K backlight rim sculpting shoulders while front face sits in moody half-shadow.',
    directorUseCase: 'Tension pivot or contrarian confession beat before revealing the solution.',
    tags: ['silhouette', 'tension', 'dramatic', 'rim light', 'noir'],
    silhouetteKind: 'silhouette-walk',
    accentDirection: 'back',
  },
  {
    id: 'ref-neon-practical-mcu',
    title: 'Practical Tube Accent Portrait',
    shotSize: 'MCU',
    lensMm: '50mm',
    cameraMove: 'Push-In',
    lightingMood: 'Neon Practical',
    framingMoodToken: 'teal-amber',
    paletteHexes: ['#091219', '#2BB3C0', '#FB923C'],
    keyToFillRatio: '3:1',
    lightingRecipe: 'Exposed background RGB/bi-color practical tube in cyan balanced against warm skin key.',
    directorUseCase: 'High-polish creator studio commentary or gear deep-dive segment.',
    tags: ['mcu', 'practical tube', 'studio', 'modern', 'color contrast'],
    silhouetteKind: 'portrait',
    accentDirection: 'right',
  },
  {
    id: 'ref-daylight-compression-cu',
    title: 'Shallow Telephoto Compression Close-Up',
    shotSize: 'CU',
    lensMm: '85mm',
    cameraMove: 'Handheld',
    lightingMood: 'Soft Daylight',
    framingMoodToken: 'clean-daylight',
    paletteHexes: ['#101C24', '#7DD3FC', '#F8FAFC'],
    keyToFillRatio: '2:1',
    lightingRecipe: 'Diffused overcast skylight with creamy background separation at f/1.8–f/2.2.',
    directorUseCase: 'Vulnerable story beat or crisp final CTA delivered straight into the lens.',
    tags: ['85mm', 'bokeh', 'cta', 'portrait', 'natural'],
    silhouetteKind: 'portrait',
    accentDirection: 'left',
  },
  {
    id: 'ref-wide-amber-corridor',
    title: 'Deep 24mm Environment + Practical Depth',
    shotSize: 'WS',
    lensMm: '24mm',
    cameraMove: 'Whip-Pan',
    lightingMood: 'Darkroom Warm',
    framingMoodToken: 'darkroom-warm',
    paletteHexes: ['#140C08', '#F28C28', '#1E293B'],
    keyToFillRatio: '5:1',
    lightingRecipe: 'Layered tungsten practicals receding into deep background with crisp 24mm foreground space.',
    directorUseCase: 'Dynamic transition or walk-and-talk opener that breaks static talking-head fatigue.',
    tags: ['24mm', 'depth', 'whip pan', 'environment', 'warm'],
    silhouetteKind: 'wide-gym',
    accentDirection: 'top',
  },
  {
    id: 'ref-neon-macro-gear',
    title: 'Cyan Rim Lens Glass Detail',
    shotSize: 'ECU',
    lensMm: '85mm',
    cameraMove: 'Slide',
    lightingMood: 'Neon Practical',
    framingMoodToken: 'teal-amber',
    paletteHexes: ['#060D12', '#2BB3C0', '#E2EBEE'],
    keyToFillRatio: '6:1',
    lightingRecipe: 'Cool 6500K edge tube catching glass coatings and knurled focus rings.',
    directorUseCase: 'Tactile transition insert between spoken beats to reset viewer eye attention.',
    tags: ['lens', 'coating', 'cyan rim', 'slider', 'insert'],
    silhouetteKind: 'macro-dial',
    accentDirection: 'left',
  },
];

function escapeSvgText(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a lightweight offline-safe procedural SVG visual plate (as data URL)
 * matching each ShotDeck reference's shot size, lighting direction, and 3-swatch palette.
 */
export function buildShotDeckPlateSvgDataUrl(plate: ShotDeckReferencePlate): string {
  const [bg, secondary, accent] = plate.paletteHexes;
  const lightX =
    plate.accentDirection === 'left'
      ? '18%'
      : plate.accentDirection === 'right'
        ? '84%'
        : plate.accentDirection === 'top'
          ? '50%'
          : '62%';
  const lightY = plate.accentDirection === 'top' ? '14%' : '30%';

  let silhouetteMarkup = '';
  if (plate.silhouetteKind === 'macro-dial') {
    silhouetteMarkup = `
      <circle cx="160" cy="96" r="52" fill="#0A1014" stroke="${secondary}" stroke-width="2" stroke-opacity="0.85"/>
      <circle cx="160" cy="96" r="36" fill="none" stroke="${accent}" stroke-width="1.5" stroke-dasharray="4 4"/>
      <circle cx="160" cy="96" r="14" fill="${secondary}" fill-opacity="0.22" stroke="${accent}" stroke-width="2"/>
      <line x1="160" y1="36" x2="160" y2="54" stroke="${accent}" stroke-width="2"/>
    `;
  } else if (plate.silhouetteKind === 'overhead-desk') {
    silhouetteMarkup = `
      <rect x="64" y="34" width="192" height="122" rx="8" fill="#091015" stroke="${secondary}" stroke-opacity="0.6" stroke-width="1.5" stroke-dasharray="5 4"/>
      <rect x="116" y="64" width="88" height="58" rx="6" fill="#0E171D" stroke="${accent}" stroke-width="1.8"/>
      <circle cx="160" cy="93" r="16" fill="none" stroke="${secondary}" stroke-width="2"/>
      <rect x="218" y="68" width="24" height="50" rx="3" fill="${accent}" fill-opacity="0.2" stroke="${accent}" stroke-opacity="0.7"/>
    `;
  } else if (plate.silhouetteKind === 'wide-gym') {
    silhouetteMarkup = `
      <line x1="0" y1="142" x2="320" y2="142" stroke="${secondary}" stroke-opacity="0.35" stroke-width="1"/>
      <line x1="0" y1="180" x2="160" y2="108" stroke="${secondary}" stroke-opacity="0.22" stroke-width="1"/>
      <line x1="320" y1="180" x2="160" y2="108" stroke="${secondary}" stroke-opacity="0.22" stroke-width="1"/>
      <rect x="28" y="28" width="46" height="92" fill="${secondary}" fill-opacity="0.18" stroke="${secondary}" stroke-opacity="0.45"/>
      <circle cx="160" cy="84" r="11" fill="#0B1216" stroke="${accent}" stroke-width="1.6"/>
      <path d="M144 152 L149 102 C151 96, 169 96, 171 102 L176 152 Z" fill="#0B1216" stroke="${secondary}" stroke-width="1.4"/>
    `;
  } else if (plate.silhouetteKind === 'ots-screen') {
    silhouetteMarkup = `
      <rect x="128" y="42" width="156" height="98" rx="5" fill="#0D1920" stroke="${secondary}" stroke-width="1.8"/>
      <rect x="140" y="54" width="90" height="48" rx="3" fill="${secondary}" fill-opacity="0.18"/>
      <rect x="140" y="110" width="132" height="14" rx="2" fill="${accent}" fill-opacity="0.32"/>
      <path d="M18 180 C30 98, 102 98, 118 180 Z" fill="#05080A" stroke="${accent}" stroke-opacity="0.55" stroke-width="1.8"/>
    `;
  } else if (plate.silhouetteKind === 'silhouette-walk') {
    silhouetteMarkup = `
      <circle cx="160" cy="64" r="22" fill="#040709" stroke="${secondary}" stroke-width="2"/>
      <path d="M114 176 L124 98 C128 84, 192 84, 196 98 L206 176 Z" fill="#040709" stroke="${accent}" stroke-width="2"/>
    `;
  } else {
    silhouetteMarkup = `
      <circle cx="160" cy="70" r="25" fill="#0A1217" stroke="${accent}" stroke-opacity="0.75" stroke-width="1.8"/>
      <path d="M104 178 C112 118, 208 118, 216 178 Z" fill="#091015" stroke="${secondary}" stroke-opacity="0.75" stroke-width="1.6"/>
    `;
  }

  const label = escapeSvgText(`${plate.shotSize} · ${plate.lensMm} · ${plate.keyToFillRatio}`);
  const moodText = escapeSvgText(plate.lightingMood);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg}"/>
        <stop offset="100%" stop-color="#05080A"/>
      </linearGradient>
      <radialGradient id="glow" cx="${lightX}" cy="${lightY}" r="70%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.5"/>
        <stop offset="48%" stop-color="${secondary}" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="320" height="180" fill="url(#bg)"/>
    <rect width="320" height="180" fill="url(#glow)"/>
    <g stroke="#E2EBEE" stroke-opacity="0.08" stroke-width="1">
      <line x1="106" y1="0" x2="106" y2="180"/>
      <line x1="213" y1="0" x2="213" y2="180"/>
      <line x1="0" y1="60" x2="320" y2="60"/>
      <line x1="0" y1="120" x2="320" y2="120"/>
    </g>
    ${silhouetteMarkup}
    <rect x="10" y="10" width="166" height="20" rx="3" fill="#070B0E" fill-opacity="0.78"/>
    <text x="16" y="23" fill="#F1F5F6" font-family="monospace" font-size="9.5" font-weight="700">${label}</text>
    <text x="310" y="168" text-anchor="end" fill="${accent}" font-family="monospace" font-size="9" font-weight="600">${moodText}</text>
  </svg>`;

  const base64 =
    typeof Buffer !== 'undefined'
      ? Buffer.from(svg, 'utf-8').toString('base64')
      : btoa(unescape(encodeURIComponent(svg)));

  return `data:image/svg+xml;base64,${base64}`;
}

export interface ShotDeckFilterCriteria {
  query?: string;
  shotSize?: ShotSizeCode | 'ALL';
  lightingMood?: ShotDeckMoodCategory | 'ALL';
  lensMm?: '24mm' | '35mm' | '50mm' | '85mm' | 'ALL';
}

export function filterShotDeckReferences(
  references: ShotDeckReferencePlate[],
  criteria: ShotDeckFilterCriteria
): ShotDeckReferencePlate[] {
  const q = (criteria.query || '').trim().toLowerCase();
  const shotSize = criteria.shotSize && criteria.shotSize !== 'ALL' ? criteria.shotSize : null;
  const lightingMood =
    criteria.lightingMood && criteria.lightingMood !== 'ALL' ? criteria.lightingMood : null;
  const lensMm = criteria.lensMm && criteria.lensMm !== 'ALL' ? criteria.lensMm : null;

  return references.filter((plate) => {
    if (shotSize && plate.shotSize !== shotSize) return false;
    if (lightingMood && plate.lightingMood !== lightingMood) return false;
    if (lensMm && plate.lensMm !== lensMm) return false;
    if (!q) return true;
    const haystack = `${plate.title} ${plate.lightingRecipe} ${plate.directorUseCase} ${plate.lightingMood} ${plate.shotSize} ${plate.lensMm} ${plate.tags.join(' ')}`.toLowerCase();
    return haystack.includes(q);
  });
}
