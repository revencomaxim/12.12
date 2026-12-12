export interface FirstVideoChecklistState {
  dnaMapped: boolean;
  pinnedReel: boolean;
  draftedScript: boolean;
  dismissed: boolean;
}

export const FIRST_VIDEO_CHECKLIST_STORAGE_KEY = 'youtumax_first_video_checklist';

export const DEFAULT_FIRST_VIDEO_CHECKLIST: FirstVideoChecklistState = {
  dnaMapped: true,
  pinnedReel: false,
  draftedScript: false,
  dismissed: false,
};

export function loadFirstVideoChecklist(hasCompletedDna: boolean): FirstVideoChecklistState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_FIRST_VIDEO_CHECKLIST, dnaMapped: hasCompletedDna };
  }
  try {
    const raw = window.localStorage.getItem(FIRST_VIDEO_CHECKLIST_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_FIRST_VIDEO_CHECKLIST, dnaMapped: hasCompletedDna };
    }
    const parsed = JSON.parse(raw) as Partial<FirstVideoChecklistState>;
    return {
      dnaMapped: typeof parsed.dnaMapped === 'boolean' ? parsed.dnaMapped : hasCompletedDna,
      pinnedReel: Boolean(parsed.pinnedReel),
      draftedScript: Boolean(parsed.draftedScript),
      dismissed: Boolean(parsed.dismissed),
    };
  } catch {
    return { ...DEFAULT_FIRST_VIDEO_CHECKLIST, dnaMapped: hasCompletedDna };
  }
}

export function saveFirstVideoChecklist(state: FirstVideoChecklistState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(FIRST_VIDEO_CHECKLIST_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / privacy restrictions
  }
}

export function isFirstVideoChecklistDone(state: FirstVideoChecklistState): boolean {
  return (
    state.dismissed ||
    (state.dnaMapped && state.pinnedReel && state.draftedScript)
  );
}

export function getFirstVideoCompletedCount(state: FirstVideoChecklistState): number {
  return (
    (state.dnaMapped ? 1 : 0) +
    (state.pinnedReel ? 1 : 0) +
    (state.draftedScript ? 1 : 0)
  );
}
