import React, { useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { ArrowRight, Clock, Film, Search, Sparkles, X } from 'lucide-react';
import {
  BLUEPRINT_FORMAT_FILTERS,
  BLUEPRINT_GOAL_FILTERS,
  PROVEN_SCRIPT_BLUEPRINTS,
  filterProvenScriptBlueprints,
  type BlueprintBeatRoleColor,
  type BlueprintFormatCategory,
  type BlueprintGoalCategory,
  type ProvenScriptBlueprint,
} from '../data/provenScriptBlueprints';

export interface ProvenBlueprintsGalleryProps {
  onSelectBlueprint: (blueprint: ProvenScriptBlueprint) => void;
  activeCreatorNiche?: string;
  compactHeader?: boolean;
}

const BEAT_SEGMENT_COLORS: Record<BlueprintBeatRoleColor, { bar: string; dot: string; text: string }> = {
  amber: {
    bar: 'bg-[#38bdf8]/90 hover:bg-[#38bdf8]',
    dot: 'bg-[#38bdf8]',
    text: 'text-[#7dd3fc]',
  },
  sky: {
    bar: 'bg-[#38BDF8]/85 hover:bg-[#56CCFC]',
    dot: 'bg-[#38BDF8]',
    text: 'text-[#7DD3FC]',
  },
  emerald: {
    bar: 'bg-[#34D399]/85 hover:bg-[#4AE0AB]',
    dot: 'bg-[#34D399]',
    text: 'text-[#6EE7B7]',
  },
  rose: {
    bar: 'bg-[#FB7185]/85 hover:bg-[#FC8899]',
    dot: 'bg-[#FB7185]',
    text: 'text-[#FDA4AF]',
  },
  violet: {
    bar: 'bg-[#A78BFA]/85 hover:bg-[#B89DFC]',
    dot: 'bg-[#A78BFA]',
    text: 'text-[#C4B5FD]',
  },
};

export const ProvenBlueprintsGallery: React.FC<ProvenBlueprintsGalleryProps> = ({
  onSelectBlueprint,
  activeCreatorNiche,
  compactHeader = false,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [goalFilter, setGoalFilter] = useState<'All' | BlueprintGoalCategory>('All');
  const [formatFilter, setFormatFilter] = useState<'All Formats' | BlueprintFormatCategory>(
    'All Formats'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredBeatByCard, setHoveredBeatByCard] = useState<Record<string, number>>({});

  const visibleBlueprints = useMemo(
    () =>
      filterProvenScriptBlueprints({
        goalFilter,
        formatFilter,
        searchQuery,
      }),
    [goalFilter, formatFilter, searchQuery]
  );

  const hasActiveFilters =
    goalFilter !== 'All' || formatFilter !== 'All Formats' || searchQuery.trim().length > 0;

  return (
    <section
      data-testid="proven-blueprints-gallery"
      aria-label={t('studio:provenBlueprints.n10ProvenViralScriptBlueprintsStudio')}
      className="space-y-4 sm:space-y-5 min-w-0 max-w-full overflow-x-hidden"
    >
      {/* Hero Craft Header */}
      <div className="rounded-xl bg-[#10141A] border border-white/[0.08] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#38bdf8]">
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('studio:provenBlueprints.interactiveScriptCraftLab10Proven')}</span>
            </div>
            <h2
              className={`font-display font-bold text-[#F8FAFC] tracking-tight ${
                compactHeader ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-[26px]'
              }`}
            >
              {t('studio:provenBlueprints.n10ProvenViralScriptBlueprints')}
            </h2>
            <p className="text-xs sm:text-sm text-[#94A3B8] max-w-2xl leading-relaxed">
              {t('studio:provenBlueprints.scrubBeatByBeatPacingRatios')}
            </p>
          </div>

          {activeCreatorNiche && (
            <div className="text-xs text-[#94A3B8] font-mono shrink-0">
              <span className="text-[#64748B]">{t('studio:provenBlueprints.activeDna')}{' '}</span>
              <span className="text-[#E2E8F0]">{activeCreatorNiche}</span>
            </div>
          )}
        </div>

        {/* Search + Filter Controls */}
        <div className="space-y-3 pt-1 border-t border-white/[0.06]">
          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 justify-between">
            {/* Search Input (>= 16px text on mobile prevents iOS Safari zoom) */}
            <div className="relative w-full lg:w-72 shrink-0">
              <Search
                className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                data-testid="blueprints-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('studio:provenBlueprints.searchHooksTensionFormats')}
                aria-label={t('studio:provenBlueprints.searchProvenScriptBlueprints')}
                className="w-full min-h-[44px] md:min-h-[38px] pl-9 pr-9 py-2 rounded-lg bg-[#0B0E11] border border-white/[0.10] text-base md:text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#38bdf8]"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label={t('studio:provenBlueprints.clearBlueprintSearch')}
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] inline-flex items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Goal Filter Chips */}
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label={t('studio:provenBlueprints.filterBlueprintsByGoal')}
            >
              {BLUEPRINT_GOAL_FILTERS.map((goal) => {
                const active = goalFilter === goal;
                return (
                  <button
                    key={goal}
                    type="button"
                    data-testid={`blueprint-goal-filter-${goal.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                    aria-pressed={active}
                    onClick={() => setGoalFilter(goal)}
                    className={`min-h-[44px] md:min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'bg-[#38bdf8] text-[#0B0E11] border-[#38bdf8]'
                        : 'bg-[#0B0E11] text-[#CBD5E1] border-white/[0.08] hover:border-white/[0.2] hover:text-white'
                    }`}
                  >
                    {goal}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Format Chips + Result Count */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label={t('studio:provenBlueprints.filterBlueprintsByShootingFormat')}
            >
              {BLUEPRINT_FORMAT_FILTERS.map((fmt) => {
                const active = formatFilter === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    data-testid={`blueprint-format-filter-${fmt.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                    aria-pressed={active}
                    onClick={() => setFormatFilter(fmt)}
                    className={`min-h-[44px] md:min-h-[30px] px-3 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'bg-[#1F2937] text-[#7dd3fc] border-[#38bdf8]/60'
                        : 'bg-transparent text-[#94A3B8] border-white/[0.08] hover:border-white/[0.18] hover:text-[#E2E8F0]'
                    }`}
                  >
                    {fmt}
                  </button>
                );
              })}
            </div>

            <div className="text-[11px] font-mono text-[#64748B] tabular-nums">
              {t('studio:provenBlueprints.showing')}{' '}{visibleBlueprints.length}{' '}{t('studio:provenBlueprints.of')}{' '}{PROVEN_SCRIPT_BLUEPRINTS.length}{' '}{t('studio:provenBlueprints.architectures')}
            </div>
          </div>
        </div>
      </div>

      {/* Empty Search Fallback */}
      {visibleBlueprints.length === 0 ? (
        <div
          data-testid="blueprints-empty-filter-state"
          className="rounded-xl bg-[#10141A] border border-white/[0.08] p-8 text-center space-y-3"
        >
          <p className="text-sm font-semibold text-[#F8FAFC]">
            {t('studio:provenBlueprints.noScriptBlueprintsMatchThatCombination')}
          </p>
          <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
            {t('studio:provenBlueprints.tryClearingYourSearchOrSwitching')}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setGoalFilter('All');
                setFormatFilter('All Formats');
                setSearchQuery('');
              }}
              className="inline-flex items-center justify-center min-h-[44px] md:min-h-[36px] px-4 py-2 rounded-lg text-xs font-semibold bg-[#38bdf8] text-[#0B0E11] hover:bg-[#38bdf8] cursor-pointer"
            >
              {t('studio:provenBlueprints.resetFilters')}
            </button>
          )}
        </div>
      ) : (
        /* Blueprint Cards Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          {visibleBlueprints.map((bp) => {
            const activeHoverIdx = hoveredBeatByCard[bp.id] ?? 0;
            const inspectedBeat = bp.beats[activeHoverIdx] || bp.beats[0];
            const inspectedColor =
              BEAT_SEGMENT_COLORS[inspectedBeat.roleColor] || BEAT_SEGMENT_COLORS.amber;

            return (
              <article
                key={bp.id}
                data-testid={`blueprint-card-${bp.id}`}
                className="group rounded-xl bg-[#10141A] border border-white/[0.08] hover:border-[#38bdf8]/45 transition-colors p-4 sm:p-5 flex flex-col justify-between gap-4 min-w-0"
              >
                <div className="space-y-3 min-w-0">
                  {/* Card Top Meta Row (quiet · separated metadata per design system) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                    <div className="flex flex-wrap items-center gap-1.5 text-[#94A3B8] min-w-0">
                      <span className="text-[#38bdf8] font-semibold">
                        #{String(bp.order).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#E2E8F0]">{bp.goalCategory}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[#94A3B8] shrink-0">
                      <span className="inline-flex items-center gap-1">
                        <Film className="w-3 h-3 text-[#64748B]" aria-hidden="true" />
                        <span>{bp.idealFormat}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 tabular-nums text-[#CBD5E1]">
                        <Clock className="w-3 h-3 text-[#64748B]" aria-hidden="true" />
                        <span>{bp.idealLengthLabel}</span>
                      </span>
                    </div>
                  </div>

                  {/* Title & Subtitle */}
                  <div className="space-y-1">
                    <h3 className="font-display text-lg sm:text-xl font-bold text-[#F8FAFC] leading-snug group-hover:text-[#7dd3fc] transition-colors">
                      {bp.name}
                    </h3>
                    <p className="text-xs sm:text-[13px] text-[#94A3B8] leading-relaxed">
                      {bp.shortSubtitle}
                    </p>
                  </div>

                  {/* Interactive Visual Beat-Pacing Bar */}
                  <div className="rounded-lg bg-[#0B0E11] border border-white/[0.06] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono uppercase tracking-wider text-[#64748B]">
                        {t('studio:provenBlueprints.beatPacing')}{bp.beats.length}{' '}{t('studio:provenBlueprints.beats')}
                      </span>
                      <span className={`font-medium truncate ${inspectedColor.text}`}>
                        B{inspectedBeat.index}: {inspectedBeat.label} · {inspectedBeat.timeRange}
                      </span>
                    </div>

                    <div
                      className="flex items-center gap-1 h-3 w-full"
                      role="group"
                      aria-label={t('studio:auto.beatPacingProportions', { v1: bp.name })}
                    >
                      {bp.beats.map((beat, idx) => {
                        const colors =
                          BEAT_SEGMENT_COLORS[beat.roleColor] || BEAT_SEGMENT_COLORS.amber;
                        const isInspected = idx === activeHoverIdx;
                        return (
                          <button
                            key={beat.index}
                            type="button"
                            onMouseEnter={() =>
                              setHoveredBeatByCard((prev) => ({ ...prev, [bp.id]: idx }))
                            }
                            onFocus={() =>
                              setHoveredBeatByCard((prev) => ({ ...prev, [bp.id]: idx }))
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              setHoveredBeatByCard((prev) => ({ ...prev, [bp.id]: idx }));
                            }}
                            style={{ width: `${beat.durationPct}%` }}
                            title={t('studio:auto.beat', { v1: beat.index, v2: beat.label, v3: beat.timeRange })}
                            aria-label={t('studio:auto.previewBeat', { v1: beat.index, v2: beat.label, v3: beat.timeRange })}
                            className={`h-full rounded-sm transition-all cursor-pointer ${colors.bar} ${
                              isInspected
                                ? 'ring-1 ring-white/80 scale-y-110 opacity-100'
                                : 'opacity-75'
                            }`}
                          />
                        );
                      })}
                    </div>

                    <p className="text-[11px] text-[#94A3B8] leading-snug line-clamp-1">
                      <span className="text-[#CBD5E1] font-medium">
                        {bp.retentionHookMechanic}:
                      </span>{' '}
                      {inspectedBeat.retentionPsychology}
                    </p>
                  </div>
                </div>

                {/* Footer Row: Quiet Tags + 1-Tap Inspect CTA */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/[0.06]">
                  <p className="text-[11px] text-[#64748B] truncate max-w-full sm:max-w-[58%]">
                    {bp.bestForTags.join(' · ')}
                  </p>

                  <button
                    type="button"
                    data-testid={`inspect-blueprint-btn-${bp.id}`}
                    onClick={() => onSelectBlueprint(bp)}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-4 py-2 rounded-lg text-xs font-semibold bg-[#18202A] hover:bg-[#ffffff] text-[#7dd3fc] hover:text-[#0B0E11] border border-[#38bdf8]/35 hover:border-[#38bdf8] transition-colors cursor-pointer shrink-0"
                  >
                    <span>{t('studio:provenBlueprints.inspectAdapt')}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
