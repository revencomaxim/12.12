import React, { useMemo } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatRelativeTime as formatRelativeTimeI18n } from '../i18n/formatters';
import type { UiLanguage } from '../i18n/supportedLanguages';
import {
  ArrowRight,
  Camera,
  Clock,
  FileText,
  FolderOpen,
  Layers,
  LayoutTemplate,
  MessageSquareText,
  Mic,
  Sparkles,
} from 'lucide-react';
import type { ScriptBlueprint } from '../types/script';
import { isScriptArchived } from '../utils/scriptArchiveUtils';
import {
  STUDIO_SHELF_ORDER,
  buildFormatQuickPickChips,
  getStudioShelfConfig,
  resolveStudioShelf,
  type StudioShelfId,
} from '../utils/scriptStudioUtils';
import type { VideoRadarFormatId } from '../utils/videoRadarFormats';

export interface CreateProjectLaunchpadProps {
  savedScripts: ScriptBlueprint[];
  onSelectFormat: (formatId: VideoRadarFormatId, shelfId: StudioShelfId) => void;
  onSelectQuickPath: (path: 'brief' | 'blueprints' | 'voice') => void;
  onContinueProject: (scriptId: string) => void;
  onOpenLibraryProjects: () => void;
}

const SHELF_ICON: Record<StudioShelfId, React.FC<{ className?: string; 'aria-hidden'?: boolean }>> = {
  scripts: FileText,
  shot_lists: Camera,
  storyboards: Layers,
  dialogue_skits: MessageSquareText,
};

const SHELF_ACCENT: Record<
  StudioShelfId,
  { iconColor: string; tagClass: string; chipClass: string }
> = {
  scripts: {
    iconColor: 'text-[#38bdf8]',
    tagClass: 'text-[#38bdf8]',
    chipClass:
      'border-[#38bdf8]/30 bg-[#38bdf8]/10 text-[#38bdf8] hover:bg-[#38bdf8]/18',
  },
  shot_lists: {
    iconColor: 'text-[#38bdf8]',
    tagClass: 'text-[#38bdf8]',
    chipClass:
      'border-white/[0.12] bg-[#191a1f] text-[#d0d6e0] hover:border-[#38bdf8]/50 hover:text-[#f7f8f8]',
  },
  storyboards: {
    iconColor: 'text-[#8b5cf6]',
    tagClass: 'text-[#a78bfa]',
    chipClass:
      'border-[#8b5cf6]/30 bg-[#8b5cf6]/12 text-[#a78bfa] hover:bg-[#8b5cf6]/20',
  },
  dialogue_skits: {
    iconColor: 'text-[#22c55e]',
    tagClass: 'text-[#22c55e]',
    chipClass:
      'border-[#22c55e]/30 bg-[#22c55e]/12 text-[#22c55e] hover:bg-[#22c55e]/20',
  },
};

function formatStageLabel(
  stage: string | null | undefined,
  t: (key: string) => string
): string {
  switch (stage) {
    case 'idea':
      return t('studio:launchpad.stages.idea');
    case 'scripting':
      return t('studio:launchpad.stages.scripting');
    case 'ready_to_film':
      return t('studio:launchpad.stages.ready_to_film');
    case 'filmed':
      return t('studio:launchpad.stages.filmed');
    case 'editing':
      return t('studio:launchpad.stages.editing');
    case 'posted':
    case 'published':
      return t('studio:launchpad.stages.posted');
    default:
      return t('studio:launchpad.stages.in_progress');
  }
}

function formatLaunchpadRelativeTime(
  iso: string | null | undefined,
  lang: UiLanguage,
  t: (key: string) => string
): string {
  if (!iso) return t('studio:launchpad.recentlyEdited');
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return t('studio:launchpad.recentlyEdited');
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 2) return t('studio:launchpad.justNow');
  return formatRelativeTimeI18n(ms, lang);
}

/**
 * Clean Create Launchpad — lands users directly on the 4 creation options
 * instead of dumping them into a wall of old saved scripts.
 */
export const CreateProjectLaunchpad: React.FC<CreateProjectLaunchpadProps> = ({
  savedScripts,
  onSelectFormat,
  onSelectQuickPath,
  onContinueProject,
  onOpenLibraryProjects,
}) => {
  useRequireNamespace('studio');
  const { t, language } = useLanguage();
  const quickChips = useMemo(() => buildFormatQuickPickChips(), []);

  const activeProjects = useMemo(
    () => savedScripts.filter((s) => !isScriptArchived(s)),
    [savedScripts]
  );

  const latestProject = useMemo(() => {
    if (activeProjects.length === 0) return null;
    return [...activeProjects].sort((a, b) => {
      const ta = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const tb = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      return tb - ta;
    })[0];
  }, [activeProjects]);

  const totalProjectsCount = activeProjects.length;

  return (
    <div
      data-testid="create-project-launchpad"
      className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 text-[#f7f8f8]"
    >
      {/* Clean Launchpad Heading */}
      <header className="space-y-1.5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8a8f98]">
          {t('studio:launchpad.newProductionProject')}
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#f7f8f8]">
          {t('studio:launchpad.whatDoYouWantToCreate')}
        </h1>
        <p className="text-xs sm:text-sm text-[#8a8f98] max-w-2xl">
          {t('studio:launchpad.pickAProjectTypeToStart')}
        </p>
      </header>

      {/* The 4 Core Project Creation Options Upfront */}
      <section
        aria-label={t('studio:launchpad.newProductionProjectOptions')}
        data-testid="create-launchpad-options-grid"
        className="grid grid-cols-1 md:grid-cols-2 gap-3.5"
      >
        {STUDIO_SHELF_ORDER.map((shelfId) => {
          const config = getStudioShelfConfig(shelfId);
          const accent = SHELF_ACCENT[shelfId];
          const Icon = SHELF_ICON[shelfId];
          const shelfChips = quickChips.filter((c) => c.shelfId === shelfId);

          return (
            <div
              key={shelfId}
              data-testid={`create-launchpad-card-${shelfId}`}
              className="rounded-xl border border-white/[0.09] hover:border-white/[0.2] bg-[#111215] transition-colors flex flex-col justify-between overflow-hidden"
            >
              <button
                type="button"
                data-testid={`create-launchpad-btn-${shelfId}`}
                onClick={() => onSelectFormat(config.defaultFormatId, shelfId)}
                className="w-full p-4 text-left flex items-start gap-3.5 min-h-[76px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#38bdf8]"
              >
                <span className="w-10 h-10 rounded-xl border border-white/[0.09] bg-[#191a1f] flex items-center justify-center shrink-0">
                  <Icon className={`w-5 h-5 ${accent.iconColor}`} aria-hidden={true} />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#f7f8f8]">
                      {t(`studio:shelves.${shelfId}.singular`)}
                    </span>
                    <span className={`font-mono text-[10px] uppercase tracking-wider ${accent.tagClass}`}>
                      {t(`studio:shelves.${shelfId}.label`)}
                    </span>
                  </div>
                  <p className="text-xs text-[#8a8f98] leading-snug">
                    {t(`studio:shelves.${shelfId}.tagline`)}
                  </p>
                </div>
              </button>

              {shelfChips.length > 0 && (
                <div className="px-4 pb-3.5 pt-2.5 border-t border-white/[0.07] flex flex-wrap gap-1.5">
                  {shelfChips.map((chip) => (
                    <button
                      key={chip.formatId}
                      type="button"
                      data-testid={`create-launchpad-chip-${chip.formatId}`}
                      onClick={() => onSelectFormat(chip.formatId, shelfId)}
                      className={`inline-flex items-center min-h-[44px] md:min-h-[28px] px-3 md:px-2.5 py-1 rounded-md border font-mono text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${accent.chipClass}`}
                    >
                      {t(`explore:formats.${chip.formatId}.shortLabel`)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Fast AI & Template Starting Paths */}
      <section aria-label={t('studio:launchpad.aiAndTemplateShortcuts')} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          data-testid="create-launchpad-path-brief"
          onClick={() => onSelectQuickPath('brief')}
          className="flex items-center gap-2.5 px-3.5 py-2.5 min-h-[44px] text-left rounded-xl bg-[#111215] border border-white/[0.09] hover:border-[#8b5cf6]/50 transition-colors cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-[#8b5cf6] shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#f7f8f8] truncate">{t('studio:launchpad.guidedAiBrief')}</span>
        </button>
        <button
          type="button"
          data-testid="create-launchpad-path-blueprints"
          onClick={() => onSelectQuickPath('blueprints')}
          className="flex items-center gap-2.5 px-3.5 py-2.5 min-h-[44px] text-left rounded-xl bg-[#111215] border border-white/[0.09] hover:border-[#38bdf8]/50 transition-colors cursor-pointer"
        >
          <LayoutTemplate className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#f7f8f8] truncate">{t('studio:launchpad.n10ProvenBlueprints')}</span>
        </button>
        <button
          type="button"
          data-testid="create-launchpad-path-voice"
          onClick={() => onSelectQuickPath('voice')}
          className="flex items-center gap-2.5 px-3.5 py-2.5 min-h-[44px] text-left rounded-xl bg-[#111215] border border-white/[0.09] hover:border-[#22c55e]/50 transition-colors cursor-pointer"
        >
          <Mic className="w-4 h-4 text-[#22c55e] shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#f7f8f8] truncate">{t('studio:launchpad.voiceBrainstorm')}</span>
        </button>
      </section>

      {/* Bottom Quick-Resume & Library History Links */}
      <section aria-label={t('studio:launchpad.resumeOrBrowseProjectHistory')} className="space-y-2.5 pt-2 border-t border-white/[0.09]">
        {latestProject && (
          <div
            data-testid="create-continue-last-project"
            className="rounded-xl border border-white/[0.12] bg-[#111215] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0 flex-1 flex items-center gap-3">
              <span className="w-9 h-9 rounded-lg border border-white/[0.09] bg-[#191a1f] flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                  {t('studio:launchpad.continueWhereYouLeftOff')}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-[#f7f8f8]">
                  <span className="truncate max-w-[340px]">
                    {latestProject.title?.trim() || t('studio:auto.untitledProject')}
                  </span>
                  <span className="font-mono text-[11px] font-medium text-[#38bdf8]">
                    · {formatStageLabel(latestProject.productionStage, t)}
                  </span>
                  <span className="font-mono text-[11px] font-normal text-[#8a8f98]">
                    · {t(`studio:shelves.${resolveStudioShelf(latestProject)}.label`)} ·{' '}
                    {formatLaunchpadRelativeTime(latestProject.updatedAt || latestProject.createdAt, language, t)}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              data-testid="create-continue-last-project-btn"
              onClick={() => onContinueProject(latestProject.id)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-4 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>{t('studio:launchpad.continue')}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <button
          type="button"
          data-testid="create-open-library-projects"
          onClick={onOpenLibraryProjects}
          className="w-full flex items-center justify-between gap-3 min-h-[48px] px-4 py-3 rounded-xl border border-white/[0.09] hover:border-white/[0.2] bg-[#191a1f] text-left transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#d0d6e0]">
            <FolderOpen className="w-4 h-4 text-[#8a8f98] shrink-0" aria-hidden="true" />
            <span>
              {t('studio:plurals.projectHistoryButton', { count: totalProjectsCount })}
            </span>
          </span>
          <ArrowRight className="w-4 h-4 text-[#f7f8f8] shrink-0" aria-hidden="true" />
        </button>
      </section>
    </div>
  );
};
