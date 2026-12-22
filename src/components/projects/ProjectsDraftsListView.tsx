import React from 'react';
import { ArrowRight, Compass, Film, Plus } from 'lucide-react';
import type { ScriptBlueprint } from '../../types/script';
import {
  deriveProjectBadgeLabel,
  type ProjectBadgeLabel,
} from '../../utils/reelProjectStages';

export interface ProjectsDraftsListViewProps {
  scripts: ScriptBlueprint[];
  activeProjectId: string | null;
  hasStoredShotsForScript?: (scriptId: string) => boolean;
  onOpenProject: (scriptId: string) => void;
  onExploreViralReels: () => void;
  onNewReel: () => void;
}

const BADGE_CLASSES: Record<ProjectBadgeLabel, string> = {
  Idea: 'bg-[#191a1f] border-white/[0.12] text-[#d0d6e0]',
  Script: 'bg-[#191a1f] border-[#7c3aed]/40 text-[#c4b5fd]',
  Shots: 'bg-[#191a1f] border-white/[0.16] text-[#f7f8f8]',
  Edit: 'bg-[#191a1f] border-white/[0.16] text-[#f7f8f8]',
  Posted: 'bg-[#22c55e]/12 border-[#22c55e]/35 text-[#22c55e]',
};

export const ProjectsDraftsListView: React.FC<ProjectsDraftsListViewProps> = ({
  scripts,
  activeProjectId,
  hasStoredShotsForScript,
  onOpenProject,
  onExploreViralReels,
  onNewReel,
}) => {
  const activeDrafts = scripts
    .filter((s) => !s.archived)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

  if (activeDrafts.length === 0) {
    return (
      <section
        data-testid="projects-empty-state"
        aria-label="Your Reel Drafts"
        className="max-w-[1440px] mx-auto px-3 sm:px-6 pt-4 pb-2"
      >
        <div className="rounded-2xl bg-[#111215] border border-white/[0.09] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.14em] text-[#8a8f98]">
              <Film className="w-3.5 h-3.5 text-[#c4b5fd]" aria-hidden="true" />
              <span>Your Reel Projects</span>
            </div>
            <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-[#f7f8f8]">
              Start your first Reel from a proven viral structure
            </h2>
            <p className="text-sm text-[#8a8f98] leading-relaxed">
              Every Reel moves cleanly from Idea → Script → Shots → Edit in one place. Pick a viral outlier or draft from scratch.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              data-testid="projects-empty-explore-btn"
              onClick={onExploreViralReels}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Compass className="w-4 h-4" aria-hidden="true" />
              <span>Explore Viral Reels</span>
            </button>
            <button
              type="button"
              data-testid="projects-empty-new-btn"
              onClick={onNewReel}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#191a1f] border border-white/[0.12] hover:border-white/[0.2] text-sm font-semibold text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New Reel</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      data-testid="projects-drafts-list"
      aria-label="Your Reel Drafts"
      className="max-w-[1440px] mx-auto px-3 sm:px-6 pt-4 pb-2 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-[#f7f8f8]">
            Your Reel Drafts ({activeDrafts.length})
          </h2>
          <p className="text-xs text-[#8a8f98]">
            Open any draft to move freely between Idea, Script, Shots, and Edit.
          </p>
        </div>
        <button
          type="button"
          data-testid="projects-list-new-reel-btn"
          onClick={onNewReel}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3.5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>New Reel</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {activeDrafts.map((script) => {
          const badge = deriveProjectBadgeLabel(script, {
            hasShots: hasStoredShotsForScript ? hasStoredShotsForScript(script.id) : false,
          });
          const isActive = activeProjectId === script.id;
          const beatCount = Array.isArray(script.timeline) ? script.timeline.length : 0;
          return (
            <button
              key={script.id}
              type="button"
              data-testid={`project-draft-card-${script.id}`}
              onClick={() => onOpenProject(script.id)}
              className={`group text-left rounded-xl p-3.5 min-h-[84px] border transition-colors cursor-pointer flex flex-col justify-between gap-2.5 ${
                isActive
                  ? 'bg-[#191a1f] border-[#7c3aed]/55'
                  : 'bg-[#111215] border-white/[0.09] hover:border-white/[0.18]'
              }`}
            >
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-semibold text-[#f7f8f8] truncate">
                    {script.title || 'Untitled Reel'}
                  </div>
                  <p className="text-xs text-[#8a8f98] line-clamp-1">
                    {script.goal || script.subtitle || 'Open in Reel Project view'}
                  </p>
                </div>
                <span
                  data-testid={`project-draft-badge-${script.id}`}
                  className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10.5px] font-mono font-medium shrink-0 ${BADGE_CLASSES[badge]}`}
                >
                  {badge}
                </span>
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#8a8f98]">
                <span className="font-mono tabular-nums">
                  {beatCount} {beatCount === 1 ? 'beat' : 'beats'}
                  {script.targetLength ? ` · ${script.targetLength}` : ''}
                </span>
                <span className="inline-flex items-center gap-1 text-[#d0d6e0] group-hover:text-[#f7f8f8] font-medium">
                  <span>Open</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
