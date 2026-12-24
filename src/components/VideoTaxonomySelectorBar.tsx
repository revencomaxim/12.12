import React, { useMemo } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  DEFAULT_VIDEO_TAXONOMY_UI_STATE,
  TAXONOMY_AUTO_LABEL,
  VIDEO_CONTENT_ARCHETYPES,
  VIDEO_DELIVERY_FORMATS,
  VIDEO_EDITING_STYLES,
  type VideoTaxonomyUiState,
} from '../constants/videoTaxonomy';
import { ObsidianSelect, type ObsidianSelectOption } from './ObsidianSelect';

export interface VideoTaxonomyRequestFields {
  videoFormat?: string;
  editingStyle?: string;
  contentArchetype?: string;
}

export function toTaxonomyRequestPayload(
  state?: Partial<VideoTaxonomyUiState> | null
): VideoTaxonomyRequestFields {
  if (!state) return {};
  const payload: VideoTaxonomyRequestFields = {};
  if (state.videoFormat && state.videoFormat !== 'auto') {
    payload.videoFormat = state.videoFormat;
  }
  if (state.editingStyle && state.editingStyle !== 'auto') {
    payload.editingStyle = state.editingStyle;
  }
  if (state.contentArchetype && state.contentArchetype !== 'auto') {
    payload.contentArchetype = state.contentArchetype;
  }
  return payload;
}

export interface VideoTaxonomySelectorBarProps {
  value: VideoTaxonomyUiState;
  onChange: (next: VideoTaxonomyUiState) => void;
  /** Compact single-strip layout for tight toolbars (e.g. Storyboard Studio). */
  compact?: boolean;
  /** Vertical 1-column stack for narrow side inspectors. */
  stacked?: boolean;
  /** Light surface adaptation (e.g. Storyboard White Board mode). */
  lightMode?: boolean;
  /** Prefix for stable test IDs. */
  testIdPrefix?: string;
  className?: string;
}

export const VideoTaxonomySelectorBar: React.FC<VideoTaxonomySelectorBarProps> = ({
  value,
  onChange,
  compact = false,
  stacked = false,
  lightMode = false,
  testIdPrefix = 'video-taxonomy',
  className = '',
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const formatOptions = useMemo<ObsidianSelectOption[]>(
    () => [
      {
        value: 'auto',
        label: t('studio:taxonomy.autoLabel'),
        sublabel: t('studio:taxonomy.autoFormatDesc'),
      },
      ...VIDEO_DELIVERY_FORMATS.map((item) => ({
        value: item.id,
        label: t(`studio:taxonomy.formats.${item.id}.label`),
        sublabel: t(`studio:taxonomy.formats.${item.id}.desc`),
      })),
    ],
    [t]
  );

  const styleOptions = useMemo<ObsidianSelectOption[]>(
    () => [
      {
        value: 'auto',
        label: t('studio:taxonomy.autoLabel'),
        sublabel: t('studio:taxonomy.autoStyleDesc'),
      },
      ...VIDEO_EDITING_STYLES.map((item) => ({
        value: item.id,
        label: t(`studio:taxonomy.styles.${item.id}.label`),
        sublabel: t(`studio:taxonomy.styles.${item.id}.desc`),
      })),
    ],
    [t]
  );

  const archetypeOptions = useMemo<ObsidianSelectOption[]>(
    () => [
      {
        value: 'auto',
        label: t('studio:taxonomy.autoLabel'),
        sublabel: t('studio:taxonomy.autoArchetypeDesc'),
      },
      ...VIDEO_CONTENT_ARCHETYPES.map((item) => ({
        value: item.id,
        label: t(`studio:taxonomy.archetypes.${item.id}.label`),
        sublabel: t(`studio:taxonomy.archetypes.${item.id}.desc`),
      })),
    ],
    [t]
  );

  const hasCustomSelection =
    value.videoFormat !== 'auto' ||
    value.editingStyle !== 'auto' ||
    value.contentArchetype !== 'auto';

  const handleReset = () => {
    onChange({ ...DEFAULT_VIDEO_TAXONOMY_UI_STATE });
  };

  const selectLightClass = lightMode
    ? '!bg-[#F8FAFC] !text-[#0F172A] !border-[#CBD5E1] hover:!border-[#94A3B8]'
    : '';

  if (compact) {
    return (
      <div
        data-testid={`${testIdPrefix}-bar`}
        className={`hidden md:flex items-center gap-3 px-4 py-2 border-b ${
          lightMode
            ? 'bg-[#F8FAFC] border-[#CBD5E1] text-[#0F172A]'
            : 'bg-[#090F13]/95 border-[#1E2E37] text-[#F1F5F6]'
        } ${className}`}
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <SlidersHorizontal
            className={`w-3.5 h-3.5 ${lightMode ? 'text-[#0E7490]' : 'text-[#2BB3C0]'}`}
            aria-hidden="true"
          />
          <span
            className={`text-[11px] font-mono uppercase tracking-wider whitespace-nowrap ${
              lightMode ? 'text-[#475569]' : 'text-[#8CA0AB]'
            }`}
          >
            {t('studio:taxonomyBar.direction')}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2.5 flex-1 min-w-0 max-w-4xl">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-[11px] font-medium shrink-0 ${
                lightMode ? 'text-[#475569]' : 'text-[#8CA0AB]'
              }`}
            >
              {t('studio:taxonomyBar.format')}
            </span>
            <ObsidianSelect
              size="sm"
              ariaLabel={t('studio:ariaLabels.videoFormat')}
              data-testid={`${testIdPrefix}-format`}
              value={value.videoFormat}
              onChange={(next) =>
                onChange({ ...value, videoFormat: next as VideoTaxonomyUiState['videoFormat'] })
              }
              options={formatOptions}
              className={selectLightClass}
            />
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-[11px] font-medium shrink-0 ${
                lightMode ? 'text-[#475569]' : 'text-[#8CA0AB]'
              }`}
            >
              {t('studio:taxonomyBar.style')}
            </span>
            <ObsidianSelect
              size="sm"
              ariaLabel={t('studio:ariaLabels.editingStyle')}
              data-testid={`${testIdPrefix}-style`}
              value={value.editingStyle}
              onChange={(next) =>
                onChange({ ...value, editingStyle: next as VideoTaxonomyUiState['editingStyle'] })
              }
              options={styleOptions}
              className={selectLightClass}
            />
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-[11px] font-medium shrink-0 ${
                lightMode ? 'text-[#475569]' : 'text-[#8CA0AB]'
              }`}
            >
              {t('studio:taxonomyBar.archetype')}
            </span>
            <ObsidianSelect
              size="sm"
              ariaLabel={t('studio:ariaLabels.contentArchetype')}
              data-testid={`${testIdPrefix}-archetype`}
              value={value.contentArchetype}
              onChange={(next) =>
                onChange({
                  ...value,
                  contentArchetype: next as VideoTaxonomyUiState['contentArchetype'],
                })
              }
              options={archetypeOptions}
              className={selectLightClass}
            />
          </div>
        </div>

        {hasCustomSelection && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-reset`}
            onClick={handleReset}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer shrink-0 ${
              lightMode
                ? 'text-[#334155] border-[#CBD5E1] hover:bg-[#E2E8F0]'
                : 'text-[#8CA0AB] border-[#24353F] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/60'
            }`}
            title={t('studio:taxonomyBar.resetFormatStyleAndArchetypeBack')}
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>{t('studio:taxonomyBar.auto')}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid={`${testIdPrefix}-bar`}
      className={`hidden md:block rounded-lg border border-[#1E2E37] bg-[#090F13]/80 px-3.5 py-3 space-y-2.5 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]">
            {t('studio:taxonomyBar.formatStyleArchetype')}
          </span>
        </div>
        {hasCustomSelection && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-reset`}
            onClick={handleReset}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer transition-colors"
            title={t('studio:taxonomyBar.resetBackToAutoBestFrom')}
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>{t('studio:taxonomyBar.resetToAuto')}</span>
          </button>
        )}
      </div>

      <div className={stacked ? 'grid grid-cols-1 gap-2.5' : 'grid grid-cols-3 gap-2.5'}>
        <div className="min-w-0 space-y-1">
          <label className="block text-[11px] font-medium text-[#8CA0AB]">{t('studio:taxonomyBar.videoFormat')}</label>
          <ObsidianSelect
            size="sm"
            ariaLabel={t('studio:ariaLabels.videoFormat')}
            data-testid={`${testIdPrefix}-format`}
            value={value.videoFormat}
            onChange={(next) =>
              onChange({ ...value, videoFormat: next as VideoTaxonomyUiState['videoFormat'] })
            }
            options={formatOptions}
          />
        </div>

        <div className="min-w-0 space-y-1">
          <label className="block text-[11px] font-medium text-[#8CA0AB]">{t('studio:taxonomyBar.editingStyle')}</label>
          <ObsidianSelect
            size="sm"
            ariaLabel={t('studio:ariaLabels.editingStyle')}
            data-testid={`${testIdPrefix}-style`}
            value={value.editingStyle}
            onChange={(next) =>
              onChange({ ...value, editingStyle: next as VideoTaxonomyUiState['editingStyle'] })
            }
            options={styleOptions}
          />
        </div>

        <div className="min-w-0 space-y-1">
          <label className="block text-[11px] font-medium text-[#8CA0AB]">{t('studio:taxonomyBar.contentArchetype')}</label>
          <ObsidianSelect
            size="sm"
            ariaLabel={t('studio:ariaLabels.contentArchetype')}
            data-testid={`${testIdPrefix}-archetype`}
            value={value.contentArchetype}
            onChange={(next) =>
              onChange({
                ...value,
                contentArchetype: next as VideoTaxonomyUiState['contentArchetype'],
              })
            }
            options={archetypeOptions}
          />
        </div>
      </div>
    </div>
  );
};
