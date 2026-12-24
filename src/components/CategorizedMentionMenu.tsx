import React from 'react';
import { LAYER_CLASS } from '../utils/layerScale';
import {
  Archive,
  ArrowLeft,
  ChevronRight,
  FileText,
  Layers,
  LayoutGrid,
  Lightbulb,
  StickyNote,
} from 'lucide-react';
import {
  WORKSPACE_MENTION_CATEGORIES,
  type FilteredWorkspaceMentions,
  type WorkspaceMentionCategoryId,
  type WorkspaceMentionItem,
} from '../utils/workspaceMentionsUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface CategorizedMentionMenuProps {
  filtered: FilteredWorkspaceMentions;
  activeSubType: string | null;
  highlightIndex: number;
  onSelectCategory: (categoryId: WorkspaceMentionCategoryId) => void;
  onBackToCategories: () => void;
  onSelectSubType: (subType: string | null) => void;
  onSelectItem: (item: WorkspaceMentionItem) => void;
}

function renderCategoryIcon(categoryId: WorkspaceMentionCategoryId) {
  switch (categoryId) {
    case 'scripts':
      return <FileText className="w-3.5 h-3.5 shrink-0" />;
    case 'brainstorms':
      return <Lightbulb className="w-3.5 h-3.5 shrink-0" />;
    case 'carousels':
      return <Layers className="w-3.5 h-3.5 shrink-0" />;
    case 'notes':
      return <StickyNote className="w-3.5 h-3.5 shrink-0" />;
    case 'vault':
      return <Archive className="w-3.5 h-3.5 shrink-0" />;
    case 'board':
      return <LayoutGrid className="w-3.5 h-3.5 shrink-0" />;
  }
}

function getCategoryMeta(id: WorkspaceMentionCategoryId) {
  return WORKSPACE_MENTION_CATEGORIES.find((c) => c.id === id);
}

export const CategorizedMentionMenu: React.FC<CategorizedMentionMenuProps> = ({
  filtered,
  activeSubType,
  highlightIndex,
  onSelectCategory,
  onBackToCategories,
  onSelectSubType,
  onSelectItem,
}) => {
  useRequireNamespace('board');
  const { t } = useLanguage();
  const { mode, categoryRows, activeCategoryMeta, subTypes, items } = filtered;

  return (
    <div
      data-testid="categorized-mention-menu"
      onPointerDown={(e) => e.stopPropagation()}
      className={`absolute left-3.5 right-3.5 bottom-full mb-2 rounded-xl border border-[var(--ab-border,#222633)] shadow-2xl overflow-hidden ${LAYER_CLASS.DROPDOWN_POPOVER}`}
      style={{ backgroundColor: 'var(--ab-surface, #11141B)' }}
    >
      {/* Header Bar */}
      <div className="px-3 py-2 text-[10px] font-mono uppercase tracking-wider text-[var(--ab-muted,#94A3B8)] border-b border-[var(--ab-border,#222633)] flex items-center justify-between gap-2">
        {mode === 'items' && activeCategoryMeta ? (
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              data-testid="mention-back-btn"
              onClick={onBackToCategories}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md hover:bg-[var(--ab-surface-elevated,#181D28)] text-[var(--ab-text,#F3F4F6)] cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>{t('board:mentionMenu.categories')}</span>
            </button>
            <span className="opacity-40">/</span>
            <span
              className="font-semibold truncate inline-flex items-center gap-1"
              style={{ color: activeCategoryMeta.accentColor }}
            >
              {renderCategoryIcon(activeCategoryMeta.id)}
              {activeCategoryMeta.label}
            </span>
          </div>
        ) : (
          <span>
            {mode === 'search' ? t('board:auto.searchWorkspaceSources') : t('board:auto.mentionWorkspaceSection')}
          </span>
        )}
        <span className="shrink-0">
          {mode === 'categories' ? t('board:auto.enterToOpen') : t('board:auto.enterToTag')}
        </span>
      </div>

      {/* Category Drill-Down Sub-Type Filter Strip */}
      {mode === 'items' && subTypes.length > 1 && (
        <div
          data-testid="mention-subtype-filters"
          className="px-2.5 py-1.5 border-b border-[var(--ab-border,#222633)] flex items-center gap-1 overflow-x-auto"
        >
          <button
            type="button"
            data-testid="mention-subtype-all"
            onClick={() => onSelectSubType(null)}
            className={`px-2 py-0.5 rounded-md text-[10px] font-mono cursor-pointer transition-colors shrink-0 ${
              activeSubType === null
                ? 'bg-[var(--ab-accent,#38bdf8)] text-[#070B0E] font-bold'
                : 'bg-[var(--ab-surface-elevated,#181D28)] text-[var(--ab-muted,#94A3B8)] hover:text-white'
            }`}
          >{t('board:mentionMenu.all')}{' '}</button>
          {subTypes.map((st) => (
            <button
              key={st.id}
              type="button"
              data-testid={`mention-subtype-${st.id}`}
              onClick={() => onSelectSubType(st.id === activeSubType ? null : st.id)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-mono cursor-pointer transition-colors shrink-0 ${
                activeSubType === st.id
                  ? 'bg-[var(--ab-accent,#38bdf8)] text-[#070B0E] font-bold'
                  : 'bg-[var(--ab-surface-elevated,#181D28)] text-[var(--ab-muted,#94A3B8)] hover:text-white'
              }`}
            >
              {st.label} ({st.count})
            </button>
          ))}
        </div>
      )}

      {/* Body List */}
      <div className="max-h-60 overflow-y-auto divide-y divide-[var(--ab-border,#222633)]/40">
        {mode === 'categories' &&
          categoryRows.map((row, idx) => {
            const isActive = idx === highlightIndex % Math.max(1, categoryRows.length);
            return (
              <button
                key={row.meta.id}
                type="button"
                data-testid={`mention-category-${row.meta.id}`}
                onClick={() => onSelectCategory(row.meta.id)}
                className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2.5 text-xs cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-[var(--ab-accent-soft,rgba(56, 189, 248,0.14))] text-[var(--ab-text,#F3F4F6)]'
                    : 'hover:bg-[var(--ab-surface-elevated,#181D28)] text-[var(--ab-text,#F3F4F6)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: `${row.meta.accentColor}22`,
                      color: row.meta.accentColor,
                    }}
                  >
                    {renderCategoryIcon(row.meta.id)}
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-1.5">
                      <span>{row.meta.label}</span>
                      <span className="text-[10px] font-mono text-[var(--ab-muted,#94A3B8)]">
                        ({row.count})
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--ab-muted,#94A3B8)] truncate">
                      {row.subTypeSummary}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--ab-muted,#94A3B8)] shrink-0" />
              </button>
            );
          })}

        {mode === 'search' && categoryRows.length > 0 && (
          <div className="px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 bg-[var(--ab-surface-elevated,#151923)]/70">
            <span className="text-[9px] font-mono uppercase text-[var(--ab-muted,#94A3B8)] mr-1">{t('board:mentionMenu.sections')}{' '}</span>
            {categoryRows.map((row) => (
              <button
                key={row.meta.id}
                type="button"
                data-testid={`mention-category-${row.meta.id}`}
                onClick={() => onSelectCategory(row.meta.id)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold cursor-pointer hover:brightness-110 transition"
                style={{
                  borderColor: `${row.meta.accentColor}55`,
                  backgroundColor: `${row.meta.accentColor}1A`,
                  color: row.meta.accentColor,
                }}
              >
                {renderCategoryIcon(row.meta.id)}
                <span>{row.meta.label}</span>
                <span className="opacity-75">({row.count})</span>
              </button>
            ))}
          </div>
        )}

        {(mode === 'items' || mode === 'search') && items.length > 0 &&
          items.map((item, idx) => {
            const isActive = idx === highlightIndex % Math.max(1, items.length);
            const catMeta = getCategoryMeta(item.category);
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`mention-item-${item.id}`}
                onClick={() => onSelectItem(item)}
                className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-[var(--ab-accent-soft,rgba(56, 189, 248,0.14))] text-[var(--ab-text,#F3F4F6)]'
                    : 'hover:bg-[var(--ab-surface-elevated,#181D28)] text-[var(--ab-text,#F3F4F6)]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">@{item.insertToken}</div>
                  {item.preview && (
                    <div className="text-[10px] text-[var(--ab-muted,#94A3B8)] truncate mt-0.5">
                      {item.preview}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {mode === 'search' && catMeta && (
                    <span
                      className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded"
                      style={{
                        backgroundColor: `${catMeta.accentColor}1F`,
                        color: catMeta.accentColor,
                      }}
                    >
                      {catMeta.shortLabel}
                    </span>
                  )}
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--ab-surface-elevated,#181D28)] text-[var(--ab-muted,#94A3B8)]">
                    {item.subTypeLabel}
                  </span>
                </div>
              </button>
            );
          })}

        {(mode === 'items' || mode === 'search') && items.length === 0 && (
          <div className="px-3 py-4 text-center text-[11px] text-[var(--ab-muted,#94A3B8)]">{t('board:mentionMenu.noItemsInThisSectionYet')}{' '}</div>
        )}
      </div>
    </div>
  );
};
