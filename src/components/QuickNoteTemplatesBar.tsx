import React, { useMemo, useState } from 'react';
import { Bookmark, LayoutTemplate, Trash2 } from 'lucide-react';
import { IDEA_NOTE_CATEGORY_LABELS } from '../utils/notesUtils';
import type { QuickNoteTemplate } from '../utils/notesCalendarTemplates';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface QuickNoteTemplatesBarProps {
  builtInTemplates: readonly QuickNoteTemplate[];
  customTemplates: QuickNoteTemplate[];
  lastAppliedTemplateId: string | null;
  onApplyTemplate: (template: QuickNoteTemplate) => void;
  onDeleteCustomTemplate: (templateId: string) => void;
}

type TemplateScope = 'all' | 'builtin' | 'custom';

export const QuickNoteTemplatesBar: React.FC<QuickNoteTemplatesBarProps> = ({
  builtInTemplates,
  customTemplates,
  lastAppliedTemplateId,
  onApplyTemplate,
  onDeleteCustomTemplate,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [scope, setScope] = useState<TemplateScope>('all');

  const visibleTemplates = useMemo(() => {
    if (scope === 'custom') return customTemplates;
    if (scope === 'builtin') return [...builtInTemplates];
    return [...customTemplates, ...builtInTemplates];
  }, [builtInTemplates, customTemplates, scope]);

  return (
    <div
      data-testid="quick-note-templates-bar"
      className="space-y-2.5 pb-3 border-b border-white/[0.08]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <LayoutTemplate className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#F1F5F6] whitespace-nowrap">{t('explore:quickNoteTemplates.reusableTemplatesPatterns')}{' '}</span>
          <span className="hidden sm:inline text-xs text-[#7F919D] truncate">{t('explore:quickNoteTemplates.n1TapStructuredCaptureOrSave')}{' '}</span>
        </div>

        <div
          role="group"
          aria-label={t('explore:quickNoteTemplates.filterNoteTemplates')}
          className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#090C10] border border-white/[0.08]"
        >
          {(
            [
              { id: 'all' as const, label: t('explore:auto.allCount', { v1: builtInTemplates.length + customTemplates.length }) },
              { id: 'builtin' as const, label: t('explore:auto.provenTab') },
              { id: 'custom' as const, label: t('explore:auto.savedCount', { v1: customTemplates.length }) },
            ] as const
          ).map((tab) => {
            const active = scope === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`note-template-scope-${tab.id}`}
                onClick={() => setScope(tab.id)}
                className={`min-h-[32px] md:min-h-[26px] px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold'
                    : 'text-[#8C9AA6] hover:text-[#F1F5F6]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {visibleTemplates.length === 0 ? (
        <div className="px-3 py-2.5 rounded-lg border border-dashed border-white/[0.1] bg-[#0A0D12] text-xs text-[#8C9AA6]">{t('explore:quickNoteTemplates.noSavedTemplatesYetClick')}{' '}<span className="text-[#F1F5F6] font-medium">{t('explore:quickNoteTemplates.saveAsTemplate')}</span>{' '}{t('explore:quickNoteTemplates.onAnyWinningNoteBelowTo')}{' '}</div>
      ) : (
        <div className="flex items-stretch gap-2 overflow-x-auto scrollbar-none pb-1 -mx-1 px-1">
          {visibleTemplates.map((tpl) => {
            const isJustApplied = lastAppliedTemplateId === tpl.id;
            return (
              <div
                key={tpl.id}
                className={`group relative flex items-stretch shrink-0 w-[212px] sm:w-[224px] rounded-lg border transition-colors ${
                  isJustApplied
                    ? 'bg-[#38bdf8]/12 border-[#38bdf8]/60'
                    : 'bg-[#0A0D12] border-white/[0.08] hover:border-[#38bdf8]/45'
                }`}
              >
                <button
                  type="button"
                  data-testid={`note-template-apply-${tpl.id}`}
                  onClick={() => onApplyTemplate(tpl)}
                  className="flex-1 w-full min-w-0 overflow-hidden min-h-[54px] px-3 py-2 text-left cursor-pointer space-y-0.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] rounded-lg"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold text-[#F1F5F6] truncate">
                      {tpl.isCustom ? tpl.name : t(`explore:noteTemplates.${tpl.id}.name`)}
                    </span>
                    {tpl.isCustom && (
                      <Bookmark
                        className="w-3 h-3 text-[#38bdf8] shrink-0"
                        aria-label={t('explore:quickNoteTemplates.customSavedTemplate')}
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-[#8C9AA6] truncate">
                    {tpl.isCustom ? tpl.subtitle : t(`explore:noteTemplates.${tpl.id}.subtitle`)}
                  </p>
                  <div className="text-[10px] font-mono text-[#6E7E8B] truncate pt-0.5">
                    {t(`explore:noteCategories.${tpl.category}`)}
                    {isJustApplied ? t('explore:auto.applied') : ''}
                  </div>
                </button>

                {tpl.isCustom && (
                  <button
                    type="button"
                    aria-label={t('explore:auto.deleteSavedTemplate', { v1: tpl.name })}
                    data-testid={`note-template-delete-${tpl.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteCustomTemplate(tpl.id);
                    }}
                    className="self-start m-1.5 w-7 h-7 inline-flex items-center justify-center rounded-md text-[#71717A] hover:text-[#FCA5A5] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
