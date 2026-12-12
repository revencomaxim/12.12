import type { ProductionStage, ScriptBlueprint } from '../types/script';
import { getScriptStage } from './workflowUtils';

export type ScriptLibraryView = 'active' | 'favorites' | 'archive';

export function isScriptArchived(script: Pick<ScriptBlueprint, 'archived'> | null | undefined): boolean {
  return Boolean(script?.archived);
}

export function isScriptFavorite(
  script: Pick<ScriptBlueprint, 'isFavorite'> | null | undefined
): boolean {
  return Boolean(script?.isFavorite);
}

export function partitionScriptsByArchive(scripts: ScriptBlueprint[]): {
  active: ScriptBlueprint[];
  favorites: ScriptBlueprint[];
  archived: ScriptBlueprint[];
} {
  const active: ScriptBlueprint[] = [];
  const favorites: ScriptBlueprint[] = [];
  const archived: ScriptBlueprint[] = [];
  for (const script of scripts) {
    if (isScriptArchived(script)) {
      archived.push(script);
    } else {
      active.push(script);
      if (isScriptFavorite(script)) {
        favorites.push(script);
      }
    }
  }
  return { active, favorites, archived };
}

export function filterScriptLibrary(
  scripts: ScriptBlueprint[],
  options: {
    view: ScriptLibraryView;
    stageFilter?: ProductionStage | 'all';
    searchQuery?: string;
  }
): ScriptBlueprint[] {
  const { active, favorites, archived } = partitionScriptsByArchive(scripts);
  const baseList =
    options.view === 'archive'
      ? archived
      : options.view === 'favorites'
        ? favorites
        : active;
  const stage = options.stageFilter ?? 'all';
  const query = (options.searchQuery || '').trim().toLowerCase();

  return baseList.filter((script) => {
    if (stage !== 'all' && getScriptStage(script) !== stage) {
      return false;
    }
    if (!query) return true;
    const haystack = [
      script.title,
      script.subtitle,
      script.category,
      script.goal,
      script.caption,
      ...script.timeline.map((b) => `${b.onScreenText} ${b.spokenScript}`),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function setScriptArchiveState(
  script: ScriptBlueprint,
  archived: boolean,
  nowIso = new Date().toISOString()
): ScriptBlueprint {
  if (archived) {
    return {
      ...script,
      archived: true,
      archivedAt: script.archivedAt || nowIso,
      updatedAt: nowIso,
    };
  }
  const rest = { ...script };
  delete rest.archived;
  delete rest.archivedAt;
  return {
    ...rest,
    archived: false,
    updatedAt: nowIso,
  };
}

export function setScriptFavoriteState(
  script: ScriptBlueprint,
  favorite: boolean,
  nowIso = new Date().toISOString()
): ScriptBlueprint {
  if (favorite) {
    return {
      ...script,
      isFavorite: true,
      favoritedAt: script.favoritedAt || nowIso,
      updatedAt: nowIso,
    };
  }
  const rest = { ...script };
  delete rest.favoritedAt;
  return {
    ...rest,
    isFavorite: false,
    updatedAt: nowIso,
  };
}

export function pickNextVisibleScriptId(
  scripts: ScriptBlueprint[],
  removingId: string,
  targetView: ScriptLibraryView
): string {
  const remaining = scripts.filter((s) => s.id !== removingId);
  const inView =
    targetView === 'archive'
      ? remaining.filter((s) => isScriptArchived(s))
      : targetView === 'favorites'
        ? remaining.filter((s) => !isScriptArchived(s) && isScriptFavorite(s))
        : remaining.filter((s) => !isScriptArchived(s));
  return inView[0]?.id ?? remaining[0]?.id ?? '';
}
