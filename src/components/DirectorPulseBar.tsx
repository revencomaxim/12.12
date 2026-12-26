import React, { useEffect, useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { ArrowRight, ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';
import {
  dismissDirectorNudge,
  ensureProactiveNudgeBusSubscription,
  fetchProactiveDirectorNudges,
  filterVisibleDirectorNudges,
  getCachedProactiveNudges,
  getDismissedDirectorNudgeIds,
  subscribeProactiveNudgeUpdates,
  type ProactiveNudgeChip,
} from '../utils/proactiveNudgesClient';

interface DirectorPulseBarProps {
  userId?: string | null;
  profileId?: string | null;
  nicheHint?: string | null;
  surface: 'home' | 'studio';
  onRunNudge: (nudge: ProactiveNudgeChip) => void;
}

function formatNudgeCategoryLabel(
  kind: string,
  t: (key: string) => string
): string {
  switch (kind) {
    case 'competitor_breakout':
      return t('studio:directorPulse.categories.competitor_breakout');
    case 'log_posted_results':
      return t('studio:directorPulse.categories.log_posted_results');
    case 'starter_war_room':
      return t('studio:directorPulse.categories.starter_war_room');
    case 'stalled_drafts':
      return t('studio:directorPulse.categories.stalled_drafts');
    case 'taste_radar_match':
      return t('studio:directorPulse.categories.taste_radar_match');
    default:
      return t('studio:directorPulse.categories.default');
  }
}

export const DirectorPulseBar: React.FC<DirectorPulseBarProps> = ({
  userId,
  profileId,
  nicheHint,
  surface,
  onRunNudge,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [rawNudges, setRawNudges] = useState<ProactiveNudgeChip[]>(
    () => getCachedProactiveNudges(userId, profileId) ?? []
  );
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    getDismissedDirectorNudgeIds(userId, profileId)
  );
  const [storeVersion, setStoreVersion] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    ensureProactiveNudgeBusSubscription();
    return subscribeProactiveNudgeUpdates(() => {
      setDismissedIds(getDismissedDirectorNudgeIds(userId, profileId));
      setStoreVersion((v) => v + 1);
    });
  }, [userId, profileId]);

  useEffect(() => {
    let cancelled = false;
    setDismissedIds(getDismissedDirectorNudgeIds(userId, profileId));
    void fetchProactiveDirectorNudges({
      userId,
      profileId,
      niche: nicheHint,
    }).then((items) => {
      if (!cancelled) {
        setRawNudges(items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId, profileId, nicheHint, storeVersion]);

  const visibleNudges = useMemo(
    () => filterVisibleDirectorNudges(rawNudges, dismissedIds, 3),
    [rawNudges, dismissedIds]
  );

  useEffect(() => {
    if (activeIndex >= visibleNudges.length && visibleNudges.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, visibleNudges.length]);

  if (visibleNudges.length === 0) {
    return null;
  }

  const current = visibleNudges[activeIndex] ?? visibleNudges[0];
  const headline = String(current.title || current.label || '').trim();
  const detail = String(current.subtitle || current.detail || '').trim();
  const actionLabel = current.navigateTarget?.targetView
    ? t('studio:directorPulse.openResults')
    : t('studio:directorPulse.runMove');
  const categoryLabel = formatNudgeCategoryLabel(current.kind, t);

  return (
    <section
      aria-label={t('studio:directorPulse.directorPulse')}
      data-testid={`director-pulse-bar-${surface}`}
      className="rounded-xl border border-white/[0.09] bg-[#111215] px-3.5 py-2.5 sm:px-4 transition-colors"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 min-w-0">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
          <Sparkles
            className="w-4 h-4 text-[#8b5cf6] shrink-0 mt-0.5 sm:mt-0"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono text-[#8a8f98]">
              <span className="text-[#a78bfa] font-medium">{t('studio:directorPulse.directorPulse')}</span>
              <span aria-hidden="true">·</span>
              <span>{categoryLabel}</span>
              {visibleNudges.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {activeIndex + 1}/{visibleNudges.length}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs sm:text-[13px] font-semibold text-[#F1F5F6] line-clamp-2 sm:truncate mt-0.5 leading-snug">
              {headline}
            </p>
            {detail && (
              <p className="text-[11px] text-[#8CA0AB] line-clamp-2 sm:truncate leading-snug mt-0.5 sm:mt-0">
                {detail}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-1.5 shrink-0">
          {visibleNudges.length > 1 && (
            <div className="flex items-center gap-1 mr-0.5">
              <button
                type="button"
                aria-label={t('studio:directorPulse.previousSuggestion')}
                data-testid={`director-pulse-prev-${surface}`}
                onClick={() =>
                  setActiveIndex((prev) =>
                    prev <= 0 ? visibleNudges.length - 1 : prev - 1
                  )
                }
                className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center rounded-lg border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.18] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={t('studio:directorPulse.nextSuggestion')}
                data-testid={`director-pulse-next-${surface}`}
                onClick={() =>
                  setActiveIndex((prev) => (prev + 1) % visibleNudges.length)
                }
                className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center rounded-lg border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.18] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <button
            type="button"
            data-testid={`director-pulse-action-${surface}`}
            onClick={() => onRunNudge(current)}
            className="min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-xs font-semibold text-[#08090a] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>{actionLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label={t('studio:auto.dismiss', { v1: headline || 'suggestion' })}
            data-testid={`director-pulse-dismiss-${surface}`}
            onClick={() => dismissDirectorNudge(userId, profileId, current.id)}
            className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center rounded-lg border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.18] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
};
