export interface CarouselFavorites {
  fonts: string[];
  colorCombos: string[];
  stylePresets: string[];
}

export type CarouselFavoriteKind = keyof CarouselFavorites;

export const MAX_CAROUSEL_FAVORITES_PER_KIND = 40;
export const MAX_CAROUSEL_FAVORITE_ID_LENGTH = 80;

export const EMPTY_CAROUSEL_FAVORITES: CarouselFavorites = {
  fonts: [],
  colorCombos: [],
  stylePresets: [],
};

function sanitizeFavoriteList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, MAX_CAROUSEL_FAVORITE_ID_LENGTH);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_CAROUSEL_FAVORITES_PER_KIND) break;
  }
  return out;
}

export function sanitizeCarouselFavorites(raw: unknown): CarouselFavorites {
  if (!raw || typeof raw !== 'object') {
    return { fonts: [], colorCombos: [], stylePresets: [] };
  }
  const obj = raw as Record<string, unknown>;
  return {
    fonts: sanitizeFavoriteList(obj.fonts),
    colorCombos: sanitizeFavoriteList(obj.colorCombos),
    stylePresets: sanitizeFavoriteList(obj.stylePresets),
  };
}

export function isCarouselFavorite(
  favorites: CarouselFavorites,
  kind: CarouselFavoriteKind,
  id: string
): boolean {
  const clean = id.trim().slice(0, MAX_CAROUSEL_FAVORITE_ID_LENGTH);
  if (!clean) return false;
  return favorites[kind].includes(clean);
}

export function toggleCarouselFavorite(
  favorites: CarouselFavorites,
  kind: CarouselFavoriteKind,
  id: string
): CarouselFavorites {
  const clean = id.trim().slice(0, MAX_CAROUSEL_FAVORITE_ID_LENGTH);
  if (!clean) return favorites;
  const current = favorites[kind];
  const exists = current.includes(clean);
  const nextList = exists
    ? current.filter((item) => item !== clean)
    : [clean, ...current].slice(0, MAX_CAROUSEL_FAVORITES_PER_KIND);
  return {
    ...favorites,
    [kind]: nextList,
  };
}

export function mergeCarouselFavorites(
  local: CarouselFavorites,
  cloud?: CarouselFavorites | null
): CarouselFavorites {
  if (!cloud) return sanitizeCarouselFavorites(local);
  const safeLocal = sanitizeCarouselFavorites(local);
  const safeCloud = sanitizeCarouselFavorites(cloud);
  const mergeList = (a: string[], b: string[]): string[] =>
    sanitizeFavoriteList([...a, ...b]);
  return {
    fonts: mergeList(safeCloud.fonts, safeLocal.fonts),
    colorCombos: mergeList(safeCloud.colorCombos, safeLocal.colorCombos),
    stylePresets: mergeList(safeCloud.stylePresets, safeLocal.stylePresets),
  };
}

export function sortWithFavoritesFirst<T>(
  items: readonly T[],
  getId: (item: T) => string,
  favoriteIds: readonly string[]
): T[] {
  if (favoriteIds.length === 0) return [...items];
  const favSet = new Set(favoriteIds);
  const favs: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    if (favSet.has(getId(item))) {
      favs.push(item);
    } else {
      rest.push(item);
    }
  }
  return [...favs, ...rest];
}
