/**
 * Lazy on-demand loader for Carousel & Design Studio specialty display/editorial fonts.
 * Keeps `index.html` limited to the 3 core UI font families (Barlow Condensed, Inter, JetBrains Mono)
 * so initial page load is never render-blocked by 34 decorative fonts.
 */

const DESIGN_FONTS_LINK_ID = 'ytm-design-specialty-fonts';

export const DESIGN_SPECIALTY_FONTS_URL =
  'https://fonts.googleapis.com/css2?' +
  [
    'family=Anton',
    'family=Bodoni+Moda:ital,wght@0,600;0,700;1,500',
    'family=Bricolage+Grotesque:wght@600;700;800',
    'family=Caveat:wght@500;600;700',
    'family=Cormorant+Garamond:ital,wght@0,600;1,500;1,600',
    'family=DM+Sans:ital,wght@0,400;0,500;0,700;1,400',
    'family=DM+Serif+Display:ital@0;1',
    'family=Dancing+Script:wght@600;700',
    'family=EB+Garamond:ital,wght@0,500;0,600;1,500',
    'family=Figtree:wght@400;500;600;700',
    'family=Fraunces:ital,wght@0,600;0,700;1,500',
    'family=IBM+Plex+Sans:wght@400;500;600;700',
    'family=Instrument+Serif:ital@0;1',
    'family=Karla:wght@400;500;600;700',
    'family=Lato:wght@400;700;900',
    'family=Lora:ital,wght@0,500;0,600;1,400;1,500',
    'family=Manrope:wght@400;500;600;700',
    'family=Merriweather:ital,wght@0,400;0,700;1,400',
    'family=Montserrat:wght@600;700;800',
    'family=Newsreader:ital,wght@0,500;0,600;1,400',
    'family=Nunito:wght@400;600;700',
    'family=Open+Sans:wght@400;600;700',
    'family=Oswald:wght@500;600;700',
    'family=Outfit:wght@400;500;600;700',
    'family=Playfair+Display:ital,wght@0,600;0,700;1,500;1,600',
    'family=Plus+Jakarta+Sans:wght@400;500;600;700',
    'family=Prata',
    'family=Raleway:wght@400;500;600;700',
    'family=Roboto:wght@400;500;700',
    'family=Source+Serif+4:ital,wght@0,400;0,600;1,400',
    'family=Space+Grotesk:wght@500;600;700',
    'family=Space+Mono:wght@400;700',
    'family=Syne:wght@600;700;800',
    'family=Work+Sans:wght@400;500;600;700',
    'display=swap',
  ].join('&');

let designFontsInjected = false;

export function ensureDesignStudioFontsLoaded(): void {
  if (designFontsInjected || typeof document === 'undefined') return;
  if (document.getElementById(DESIGN_FONTS_LINK_ID)) {
    designFontsInjected = true;
    return;
  }
  const link = document.createElement('link');
  link.id = DESIGN_FONTS_LINK_ID;
  link.rel = 'stylesheet';
  link.href = DESIGN_SPECIALTY_FONTS_URL;
  document.head.appendChild(link);
  designFontsInjected = true;
}
