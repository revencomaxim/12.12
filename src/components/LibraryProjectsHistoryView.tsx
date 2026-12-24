import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Camera,
  FileText,
  Layers,
  MessageSquareText,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { ScriptBlueprint } from '../types/script';
import { isScriptArchived } from '../utils/scriptArchiveUtils';
import {
  STUDIO_SHELF_ORDER,
  buildStudioLibraryCardSummary,
  computeStudioShelfCounts,
  filterScriptsByShelfAndFormat,
  getStudioShelfConfig,
  resolveStudioShelf,
  type StudioShelfFilter,
  type StudioShelfId,
} from '../utils/scriptStudioUtils';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatRelativeTime, formatShortDate } from '../i18n/formatters';
import type { UiLanguage } from '../i18n/supportedLanguages';

export interface LibraryProjectsHistoryViewProps {
  scripts: ScriptBlueprint[];
  onOpenProject: (scriptId: string) => void;
  onCreateNewProject: () => void;
  onToggleArchiveProject?: (scriptId: string, archived: boolean) => void;
  onDeleteProject?: (scriptId: string) => void;
}

const SHELF_ICON: Record<StudioShelfId, React.FC<{ className?: string; 'aria-hidden'?: boolean }>> = {
  scripts: FileText,
  shot_lists: Camera,
  storyboards: Layers,
  dialogue_skits: MessageSquareText,
};

function formatStagePill(stage?: string | null): { label: string; className: string } {
  switch (stage) {
    case 'posted':
    case 'published':
      return {
        label: translateFromActiveLanguage('explore:libraryProjects.stagePosted', undefined, 'Posted'),
        className: 'border-[#22c55e]/30 bg-[#22c55e]/12 text-[#22c55e]',
      };
    case 'ready_to_film':
    case 'filmed':
      return {
        label:
          stage === 'filmed'
            ? translateFromActiveLanguage('explore:libraryProjects.stageFilmed', undefined, 'Filmed')
            : translateFromActiveLanguage('explore:libraryProjects.stageReadyToFilm', undefined, 'Ready to Film'),
        className: 'border-[#38bdf8]/30 bg-[#38bdf8]/12 text-[#38bdf8]',
      };
    case 'editing':
      return {
        label: translateFromActiveLanguage('explore:libraryProjects.stageEditing', undefined, 'Editing'),
        className: 'border-[#8b5cf6]/30 bg-[#8b5cf6]/12 text-[#a78bfa]',
      };
    default:
      return {
        label:
          stage === 'idea'
            ? translateFromActiveLanguage('explore:libraryProjects.stageIdea', undefined, 'Idea')
            : translateFromActiveLanguage('explore:libraryProjects.stageDraft', undefined, 'Draft'),
        className: 'border-white/[0.1] bg-[#191a1f] text-[#d0d6e0]',
      };
  }
}

function formatUpdatedDate(
  iso: string | null | undefined,
  lang: UiLanguage,
  recentlyLabel: string
): string {
  if (!iso) return recentlyLabel;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return recentlyLabel;
  const diffDays = Math.floor(Math.max(0, Date.now() - ms) / 86_400_000);
  if (diffDays < 7) return formatRelativeTime(ms, lang);
  return formatShortDate(ms, lang);
}

/**
 * Full Saved Project History living inside Library -> Projects.
 * Clicking any project opens that full Project workspace immediately.
 */
export const LibraryProjectsHistoryView: React.FC<LibraryProjectsHistoryViewProps> = ({
  scripts,
  onOpenProject,
  onCreateNewProject,
  onToggleArchiveProject,
  onDeleteProject,
}) => {
  useRequireNamespace('explore');
  const { t, language } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [shelfFilter, setShelfFilter] = useState<StudioShelfFilter>('all');
  const [showArchived, setShowArchived] = useState(false);

  const visiblePool = useMemo(
    () => scripts.filter((s) => (showArchived ? isScriptArchived(s) : !isScriptArchived(s))),
    [scripts, showArchived]
  );

  const archivedCount = useMemo(
    () => scripts.filter((s) => isScriptArchived(s)).length,
    [scripts]
  );

  const shelfCounts = useMemo(
    () => computeStudioShelfCounts(visiblePool),
    [visiblePool]
  );

  const filteredProjects = useMemo(() => {
    const byShelf = filterScriptsByShelfAndFormat(visiblePool, shelfFilter, 'all');
    const q = searchQuery.trim().toLowerCase();
    const matched = q
      ? byShelf.filter((s) => {
          const hay = [
            s.title,
            s.full_spoken_script,
            s.format,
            ...(s.timeline || []).map((b) => `${b.spokenScript || ''} ${b.visualCue || ''}`),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return hay.includes(q);
        })
      : byShelf;

    return [...matched].sort((a, b) => {
      const ta = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const tb = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      return tb - ta;
    });
  }, [visiblePool, shelfFilter, searchQuery]);

  return (
    <div
      data-testid="library-projects-history"
      className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5 text-[#f7f8f8]"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.09]">
        <div className="space-y-1">
          <h1 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-[#f7f8f8]">{t('explore:libraryHistory.projects')}{' '}</h1>
          <p className="text-xs sm:text-sm text-[#8a8f98]">{t('explore:libraryHistory.allYourSavedScriptsDialoguesShot')}{' '}</p>
        </div>

        <button
          type="button"
          data-testid="library-projects-new-btn"
          onClick={onCreateNewProject}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
          <span>{t('explore:libraryHistory.newProject')}</span>
        </button>
      </div>

      {/* Search + Shelf Filter Pills */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a8f98]"
            aria-hidden="true"
          />
          <input
            type="text"
            data-testid="library-projects-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('explore:libraryHistory.searchProjectsHooksOrScripts')}
            aria-label={t('explore:libraryHistory.searchSavedProjects')}
            className="w-full min-h-[44px] md:min-h-[38px] rounded-xl border border-white/[0.09] bg-[#191a1f] pl-9 pr-10 py-2 text-base md:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#38bdf8] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('explore:libraryHistory.clearProjectSearch')}
              className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[28px] md:min-h-[28px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="library-projects-shelf-all"
            onClick={() => setShelfFilter('all')}
            className={`min-h-[44px] md:min-h-[32px] px-3 rounded-full border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              shelfFilter === 'all'
                ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff]'
                : 'bg-[#111215] text-[#d0d6e0] border-white/[0.09] hover:border-white/[0.2]'
            }`}
          >{t('explore:libraryHistory.all')}{shelfCounts.all})
          </button>
          {STUDIO_SHELF_ORDER.map((shelfId) => {
            const cfg = getStudioShelfConfig(shelfId);
            const active = shelfFilter === shelfId;
            return (
              <button
                key={shelfId}
                type="button"
                data-testid={`library-projects-shelf-${shelfId}`}
                onClick={() => setShelfFilter(shelfId)}
                className={`min-h-[44px] md:min-h-[32px] px-3 rounded-full border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#191a1f] text-[#f7f8f8] border-white/[0.28]'
                    : 'bg-[#111215] text-[#8a8f98] border-white/[0.09] hover:text-[#f7f8f8] hover:border-white/[0.2]'
                }`}
              >
                {t(`studio:shelves.${shelfId}.label`)} ({shelfCounts[shelfId]})
              </button>
            );
          })}
          {archivedCount > 0 && (
            <button
              type="button"
              data-testid="library-projects-toggle-archived"
              onClick={() => setShowArchived((prev) => !prev)}
              className={`min-h-[44px] md:min-h-[32px] px-3 rounded-full border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                showArchived
                  ? 'bg-[#38bdf8]/12 border-[#38bdf8]/40 text-[#38bdf8]'
                  : 'bg-[#111215] text-[#8a8f98] border-white/[0.09] hover:text-[#f7f8f8]'
              }`}
            >{t('explore:libraryHistory.archived')}{archivedCount})
            </button>
          )}
        </div>
      </div>

      {/* Saved Projects Grid */}
      {filteredProjects.length === 0 ? (
        <div
          data-testid="library-projects-empty"
          className="rounded-2xl border border-white/[0.09] bg-[#111215] p-10 text-center space-y-3"
        >
          <p className="text-sm font-semibold text-[#f7f8f8]">
            {searchQuery.trim()
              ? t('explore:auto.noProjectsMatchYourSearch')
              : showArchived
                ? t('explore:auto.noArchivedProjects')
                : t('explore:auto.noSavedProjectsYet')}
          </p>
          <p className="text-xs text-[#8a8f98] max-w-md mx-auto">{t('explore:libraryHistory.startANewScriptShotList')}{' '}</p>
          {!showArchived && !searchQuery.trim() && (
            <button
              type="button"
              onClick={onCreateNewProject}
              className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('explore:libraryHistory.createFirstProject')}</span>
            </button>
          )}
        </div>
      ) : (
        <div
          data-testid="library-projects-grid"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5"
        >
          {filteredProjects.map((project) => {
            const shelfId = resolveStudioShelf(project);
            const shelfCfg = getStudioShelfConfig(shelfId);
            const Icon = SHELF_ICON[shelfId];
            const stagePill = formatStagePill(project.productionStage);
            const summary = buildStudioLibraryCardSummary(project);
            const archived = isScriptArchived(project);

            return (
              <article
                key={project.id}
                data-testid={`library-project-card-${project.id}`}
                className="rounded-xl border border-white/[0.09] hover:border-white/[0.2] bg-[#111215] p-4 flex flex-col justify-between gap-3.5 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#191a1f] px-2 py-0.5 text-[10.5px] font-mono text-[#38bdf8]">
                      <Icon className="w-3 h-3 shrink-0" aria-hidden={true} />
                      <span>{summary.formatLabel || shelfCfg.singular}</span>
                    </div>
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium ${stagePill.className}`}
                    >
                      {stagePill.label}
                    </span>
                  </div>

                  <button
                    type="button"
                    data-testid={`library-project-open-title-${project.id}`}
                    onClick={() => onOpenProject(project.id)}
                    className="w-full text-left space-y-1 cursor-pointer group"
                  >
                    <h2 className="text-sm font-semibold text-[#f7f8f8] group-hover:text-[#38bdf8] transition-colors line-clamp-2 leading-snug">
                      {project.title?.trim() || t('explore:auto.untitledProject')}
                    </h2>
                    {summary.previewText && (
                      <p className="text-xs text-[#8a8f98] line-clamp-2 leading-relaxed">
                        {summary.previewText}
                      </p>
                    )}
                  </button>
                </div>

                <div className="pt-2.5 border-t border-white/[0.07] flex items-center justify-between gap-2">
                  <span className="font-mono text-[10.5px] text-[#8a8f98] truncate">
                    {[summary.primaryStat, summary.secondaryStat].filter(Boolean).join(' · ') ||
                      `${(project.timeline || []).length} beats`}{' '}
                    · {formatUpdatedDate(project.updatedAt || project.createdAt, language, t('explore:libraryHistory.recently'))}
                  </span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {onToggleArchiveProject && (
                      <button
                        type="button"
                        onClick={() => onToggleArchiveProject(project.id, !archived)}
                        aria-label={archived ? t('explore:auto.restoreProject') : t('explore:auto.archiveProject')}
                        className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[32px] md:min-h-[32px] rounded-lg border border-white/[0.09] bg-[#191a1f] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                      >
                        {archived ? (
                          <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}
                    {onDeleteProject && (
                      <button
                        type="button"
                        onClick={() => onDeleteProject(project.id)}
                        aria-label={t('explore:libraryHistory.deleteProject')}
                        className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[32px] md:min-h-[32px] rounded-lg border border-white/[0.09] bg-[#191a1f] text-[#8a8f98] hover:text-[#fb7185] hover:border-[#fb7185]/35 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid={`library-project-open-btn-${project.id}`}
                      onClick={() => onOpenProject(project.id)}
                      className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[32px] px-3 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <span>{t('explore:libraryHistory.open')}</span>
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
