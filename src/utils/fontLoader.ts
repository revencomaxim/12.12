/**
 * On-demand loader for specialty display fonts used in Visual Studio & Carousel Studio.
 * Keeps `index.html` limited to the 3 core boot UI fonts (Inter, Barlow Condensed, JetBrains Mono)
 * so cold iPhone paint is never render-blocked by decorative display weights.
 */

export const DISPLAY_FONTS_LINK_ID = 'ytm-specialty-display-fonts';

export const DISPLAY_FONTS_URL =
  'https://fonts.googleapis.com/css2?' +
  [
    'family=Bebas+Neue',
    'family=Caveat:wght@600;700',
    'family=Oswald:wght@500;600;700',
    'family=Playfair+Display:ital,wght@0,600;0,700;1,600',
    'display=swap',
  ].join('&');

export interface DisplayFontDocumentLike {
  head?: {
    appendChild: (node: any) => any;
  } | null;
  getElementById: (id: string) => any;
  createElement: (tag: string) => any;
}

let displayFontsInjected = false;

export function ensureDisplayFontsLoaded(
  doc: DisplayFontDocumentLike | null = typeof document !== 'undefined' ? document : null
): boolean {
  if (displayFontsInjected || !doc || !doc.head) return false;
  if (doc.getElementById(DISPLAY_FONTS_LINK_ID)) {
    displayFontsInjected = true;
    return false;
  }
  const link = doc.createElement('link');
  link.id = DISPLAY_FONTS_LINK_ID;
  link.rel = 'stylesheet';
  link.href = DISPLAY_FONTS_URL;
  doc.head.appendChild(link);
  displayFontsInjected = true;
  return true;
}

export function resetDisplayFontsLoaderForTests(): void {
  displayFontsInjected = false;
}
