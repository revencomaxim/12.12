import { createInitialSlide } from './tastePacks.ts';
import type {
  TastePackId,
  VisualAspectRatio,
  VisualKitSummary,
  VisualProjectState,
  VisualStudioSeedPayload,
} from './types.ts';

function getStorageKey(userId: string, profileId: string): string {
  const safeUser = (userId || 'local').trim().slice(0, 80);
  const safeProfile = (profileId || 'default').trim().slice(0, 80);
  return `ytm_visual_studio_v1:${safeUser}:${safeProfile}`;
}

export function createDefaultProject(
  visualKit?: VisualKitSummary | null
): VisualProjectState {
  const defaultAspect: VisualAspectRatio =
    visualKit?.defaultAspectRatio === '4:5' ? '4:5' : '9:16';
  const defaultPack: TastePackId = visualKit?.primaryAccentHex ? 'brand-kit' : 'night-cinema';
  return {
    version: 1,
    projectId: `vp-${Date.now().toString(36)}`,
    title: 'Untitled Visual Deck',
    aspectRatio: defaultAspect,
    slides: [createInitialSlide(0, defaultPack, visualKit)],
    activeSlideIndex: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function buildProjectFromSeed(
  seed: VisualStudioSeedPayload,
  visualKit?: VisualKitSummary | null
): VisualProjectState {
  const aspectRatio: VisualAspectRatio =
    seed.aspectRatio || (seed.source === 'carousel' ? '4:5' : '9:16');
  const packId: TastePackId =
    seed.tastePackId ||
    (seed.source === 'carousel' ? 'editorial-magazine' : 'night-cinema');

  const sourceSlides = seed.slides.length > 0 ? seed.slides : [{}];
  const slides = sourceSlides.map((s, idx) => {
    const slide = createInitialSlide(idx, packId, visualKit, {
      title: s.title || `Slide ${idx + 1}`,
      headline: s.headline,
      subhead: s.subhead,
      tag: s.tag,
      cta: s.cta,
    });
    if (s.imageNoteId || s.imageSrc) {
      slide.photos[0] = {
        ...slide.photos[0],
        src: s.imageSrc || null,
        imageNoteId: s.imageNoteId || null,
        label: s.imageLabel || 'Image Note',
      };
    }
    return slide;
  });

  return {
    version: 1,
    projectId: `vp-seed-${Date.now().toString(36)}`,
    title: seed.title || 'Visual Deck',
    aspectRatio,
    slides,
    activeSlideIndex: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function saveVisualProjectToLocalStorage(
  userId: string,
  profileId: string,
  project: VisualProjectState
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    // Strip ephemeral blob: URLs (keep imageNoteId so saved Image Notes auto-rehydrate cleanly)
    const serializable: VisualProjectState = {
      ...project,
      updatedAt: new Date().toISOString(),
      slides: project.slides.map((slide) => ({
        ...slide,
        photos: slide.photos.map((photo) => ({
          ...photo,
          src:
            photo.src && photo.src.startsWith('data:image/') && photo.src.length < 220_000
              ? photo.src
              : null,
        })),
      })),
    };
    window.localStorage.setItem(
      getStorageKey(userId, profileId),
      JSON.stringify(serializable)
    );
  } catch {
    // ignore quota errors silently
  }
}

export function loadVisualProjectFromLocalStorage(
  userId: string,
  profileId: string
): VisualProjectState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId, profileId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VisualProjectState>;
    if (
      parsed &&
      parsed.version === 1 &&
      Array.isArray(parsed.slides) &&
      parsed.slides.length > 0
    ) {
      return {
        version: 1,
        projectId: String(parsed.projectId || `vp-${Date.now().toString(36)}`),
        title: String(parsed.title || 'Visual Deck'),
        aspectRatio: parsed.aspectRatio === '4:5' ? '4:5' : '9:16',
        slides: parsed.slides,
        activeSlideIndex: Math.max(
          0,
          Math.min(parsed.slides.length - 1, Number(parsed.activeSlideIndex) || 0)
        ),
        updatedAt: String(parsed.updatedAt || new Date().toISOString()),
      };
    }
    return null;
  } catch {
    return null;
  }
}
