import { createInitialSlide } from './tastePacks.ts';
import type {
  TastePackId,
  VisualAspectRatio,
  VisualKitSummary,
  VisualProjectState,
  VisualStudioSeedPayload,
} from './types.ts';

function getStorageKey(
  userId: string,
  profileId: string,
  linkedScriptId?: string | null
): string {
  const safeUser = (userId || 'local').trim().slice(0, 80);
  const safeProfile = (profileId || 'default').trim().slice(0, 80);
  const safeScript = (linkedScriptId || '').trim().slice(0, 120);
  if (safeScript) {
    return `ytm_visual_studio_v1:${safeUser}:${safeProfile}:script:${safeScript}`;
  }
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

/**
 * Strips ephemeral `blob:` URLs and caps oversized inline `data:` URLs while preserving
 * `linkedScriptId`, shot beats, spoken lines, camera cues, and persistent `imageNoteId`/https URLs.
 */
export function sanitizeVisualProjectForCloud(
  project: VisualProjectState,
  options?: { maxInlineDataUrlChars?: number }
): VisualProjectState {
  const maxDataLen = options?.maxInlineDataUrlChars ?? 48_000;
  return {
    ...project,
    version: 1,
    aspectRatio: project.aspectRatio === '4:5' ? '4:5' : '9:16',
    updatedAt: project.updatedAt || new Date().toISOString(),
    slides: (Array.isArray(project.slides) ? project.slides : []).map((slide) => ({
      ...slide,
      photos: (Array.isArray(slide.photos) ? slide.photos : []).map((photo) => {
        const rawSrc = typeof photo.src === 'string' ? photo.src.trim() : '';
        let safeSrc: string | null = null;
        if (rawSrc.startsWith('blob:')) {
          safeSrc = null;
        } else if (rawSrc.startsWith('data:image/')) {
          safeSrc = rawSrc.length <= maxDataLen ? rawSrc : null;
        } else if (rawSrc.startsWith('https://') || rawSrc.startsWith('/api/')) {
          safeSrc = rawSrc;
        }
        return {
          ...photo,
          src: safeSrc,
        };
      }),
    })),
  };
}

export function saveVisualProjectToLocalStorage(
  userId: string,
  profileId: string,
  project: VisualProjectState
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const serializable: VisualProjectState = {
      ...sanitizeVisualProjectForCloud(project, { maxInlineDataUrlChars: 220_000 }),
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(
      getStorageKey(userId, profileId, project.linkedScriptId),
      JSON.stringify(serializable)
    );
  } catch {
    // ignore quota errors silently
  }
}

export function hasStoredVisualProjectForScript(
  userId: string,
  profileId: string,
  scriptId: string
): boolean {
  if (typeof window === 'undefined' || !window.localStorage || !scriptId) return false;
  try {
    return Boolean(window.localStorage.getItem(getStorageKey(userId, profileId, scriptId)));
  } catch {
    return false;
  }
}

export function loadVisualProjectFromLocalStorage(
  userId: string,
  profileId: string,
  linkedScriptId?: string | null
): VisualProjectState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId, profileId, linkedScriptId));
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
        ...(parsed.linkedScriptId || linkedScriptId
          ? { linkedScriptId: String(parsed.linkedScriptId || linkedScriptId) }
          : {}),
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
