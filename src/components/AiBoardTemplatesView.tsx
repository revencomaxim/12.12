import React, { useMemo, useState } from 'react';
import { LAYER_CLASS } from '../utils/layerScale';
import { LinkToAgentButton } from './LinkToAgentButton';
import { OverlayPortal } from './OverlayPortal';
import {
  ArrowRight,
  Check,
  Compass,
  Copy,
  Eye,
  LayoutGrid,
  List,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { BOARD_TEMPLATES, TEMPLATE_CATEGORIES } from '../data/aiBoardTemplates';
import {
  BoardTemplate,
  BrandProfile,
  CopilotSelectedContext,
  TemplateCategory,
} from '../types/aiBoard';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface AiBoardTemplatesViewProps {
  activeBrand: BrandProfile;
  customTemplates?: BoardTemplate[];
  onDeleteCustomTemplate?: (id: string) => void;
  onLaunchTemplate: (template: BoardTemplate) => void;
  onStartGuidedTour?: () => void;
  onSelectCopilotContext?: (ctx: CopilotSelectedContext) => void;
}

export const AiBoardTemplatesView: React.FC<AiBoardTemplatesViewProps> = ({
  activeBrand,
  customTemplates = [],
  onDeleteCustomTemplate,
  onLaunchTemplate,
  onStartGuidedTour,
  onSelectCopilotContext,
}) => {
  useRequireNamespace('board');
  const { t: tUi } = useLanguage();
  const [search, setSearch] = useState('');
  const [sourceScope, setSourceScope] = useState<'all' | 'official' | 'saved'>('all');
  const [category, setCategory] = useState<'All' | TemplateCategory>('All');
  const [tagFilter, setTagFilter] = useState<string>('All');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<BoardTemplate | null>(null);

  const customIdSet = useMemo(
    () => new Set(customTemplates.map((t) => t.id)),
    [customTemplates]
  );

  const combinedTemplates = useMemo(
    () => [...customTemplates, ...BOARD_TEMPLATES],
    [customTemplates]
  );

  const allTags = useMemo(() => {
    const s = new Set<string>();
    combinedTemplates.forEach((t) => (t.tags || []).forEach((tg) => s.add(tg)));
    return ['All', ...Array.from(s).slice(0, 12)];
  }, [combinedTemplates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return combinedTemplates.filter((t) => {
      if (sourceScope === 'saved' && !customIdSet.has(t.id)) return false;
      if (sourceScope === 'official' && !t.isOfficial) return false;
      if (category !== 'All' && t.category !== category) return false;
      if (tagFilter !== 'All' && !(t.tags || []).includes(tagFilter)) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.formatLabel.toLowerCase().includes(q) ||
        (t.tags || []).some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [combinedTemplates, customIdSet, sourceScope, category, tagFilter, search]);

  const handleCopyPrompt = (tpl: BoardTemplate) => {
    navigator.clipboard?.writeText(tpl.starterPrompt).catch(() => {});
    setCopiedId(tpl.id);
    setTimeout(() => setCopiedId((cur) => (cur === tpl.id ? null : cur)), 1500);
  };

  return (
    <div
      data-testid="ai-board-templates-view"
      className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 md:pt-16 pb-20 lg:pb-8"
      style={{ backgroundColor: 'var(--ab-canvas-bg)', color: 'var(--ab-text)' }}
    >
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">{tUi('board:templates.creatorTemplates')}{combinedTemplates.length})
            </h1>
            <p className="text-xs sm:text-sm text-[var(--ab-muted)] mt-0.5">{tUi('board:templates.provenMultiCardWorkflowsAcrossAll')}{' '}
              {activeBrand.name}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onStartGuidedTour && (
              <button
                type="button"
                onClick={onStartGuidedTour}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-500/40 bg-sky-500/10 text-sky-400 text-xs font-semibold cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5" />{' '}{tUi('board:templates.tryGuidedTour')}{' '}</button>
            )}
            <div className="inline-flex rounded-xl border border-[var(--ab-border)] p-0.5 bg-[var(--ab-surface)]">
              <button
                type="button"
                aria-label={tUi('board:templates.gridView')}
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  viewMode === 'grid' ? 'bg-[var(--ab-accent)] text-white' : 'text-[var(--ab-muted)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={tUi('board:templates.tableView')}
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  viewMode === 'table' ? 'bg-[var(--ab-accent)] text-white' : 'text-[var(--ab-muted)]'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-[var(--ab-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tUi('board:templates.searchTemplates')}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs focus:outline-none focus:border-[var(--ab-accent)]"
              />
            </div>
          </div>
        </div>

        {/* Scope Tabs + Category Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--ab-border)]"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            {(
              [
                ['all', `All (${combinedTemplates.length})`],
                ['official', 'Official'],
                ['saved', `My Saved (${customTemplates.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSourceScope(id)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  sourceScope === id
                    ? 'text-white'
                    : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                }`}
                style={sourceScope === id ? { backgroundColor: 'var(--ab-accent)' } : undefined}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-1">
            {(['All', ...TEMPLATE_CATEGORIES] as const).map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'border-[var(--ab-accent)] text-white'
                      : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                  }`}
                  style={
                    active
                      ? { backgroundColor: 'var(--ab-accent)' }
                      : { backgroundColor: 'var(--ab-surface)' }
                  }
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tag Filter Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="text-[11px] font-mono text-[var(--ab-muted)] shrink-0 mr-1">{tUi('board:templates.tags')}</span>
          {allTags.map((tg) => (
            <button
              key={tg}
              type="button"
              onClick={() => setTagFilter(tg)}
              className={`px-2.5 py-1 rounded-md text-[11px] border cursor-pointer whitespace-nowrap shrink-0 ${
                tagFilter === tg
                  ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300 font-semibold'
                  : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
              }`}
            >
              {tg}
            </button>
          ))}
        </div>

        {/* Grid vs Table Rendering */}
        {viewMode === 'table' ? (
          <div
            className="rounded-2xl border border-[var(--ab-border)] overflow-x-auto"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--ab-border)] text-[11px] font-mono uppercase text-[var(--ab-muted)]">
                <tr>
                  <th className="px-4 py-3">{tUi('board:templates.name')}</th>
                  <th className="px-4 py-3">{tUi('board:templates.category')}</th>
                  <th className="px-4 py-3">{tUi('board:templates.tags2')}</th>
                  <th className="px-4 py-3">{tUi('board:templates.author')}</th>
                  <th className="px-4 py-3">{tUi('board:templates.used')}</th>
                  <th className="px-4 py-3 text-right">{tUi('board:templates.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ab-border)]">
                {filtered.map((tpl) => (
                  <tr
                    key={tpl.id}
                    onClick={() =>
                      onSelectCopilotContext?.({
                        kind: 'board-group',
                        id: tpl.id,
                        title: tpl.title,
                        subtitle: `${tpl.category} · ${tpl.formatLabel}`,
                        snippet: `${tpl.description} | Groups: ${tpl.groupNames.join(', ')}`,
                      })
                    }
                    className="hover:bg-[var(--ab-surface-subtle)] cursor-pointer"
                  >
                    <td className="px-4 py-3 font-semibold">{tpl.title}</td>
                    <td className="px-4 py-3 text-[var(--ab-muted)]">{tpl.category}</td>
                    <td className="px-4 py-3 text-[11px] text-cyan-400">
                      {(tpl.tags || []).join(' · ')}
                    </td>
                    <td className="px-4 py-3 text-[var(--ab-muted)]">
                      {tpl.authorName || tUi('board:auto.studioBlueprint')}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[var(--ab-muted)]">
                      {tpl.usageCountLabel || tpl.formatLabel || tUi('board:auto.template')}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setPreviewTemplate(tpl)}
                        className="text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                      >{tUi('board:templates.preview')}{' '}</button>
                      <button
                        type="button"
                        onClick={() => onLaunchTemplate(tpl)}
                        className="text-[var(--ab-accent)] font-semibold hover:underline cursor-pointer"
                      >{tUi('board:templates.useTemplate')}{' '}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((tpl) => {
              const isCustom = customIdSet.has(tpl.id);
              return (
                <article
                  key={tpl.id}
                  onClick={() =>
                    onSelectCopilotContext?.({
                      kind: 'board-group',
                      id: tpl.id,
                      title: tpl.title,
                      subtitle: `${tpl.category} · ${tpl.formatLabel}`,
                      snippet: `${tpl.description} | Groups: ${tpl.groupNames.join(', ')}`,
                    })
                  }
                  className="rounded-2xl border border-[var(--ab-border)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--ab-accent)]/70 transition-colors"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-mono text-[var(--ab-muted)] truncate">
                        {isCustom ? tUi('board:auto.savedBlueprint') : tpl.category} · {tpl.formatLabel}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] font-mono tabular-nums text-[var(--ab-muted)]">
                          {tpl.usageCountLabel || tpl.formatLabel || tUi('board:auto.template')}
                        </span>
                        {isCustom && onDeleteCustomTemplate && (
                          <button
                            type="button"
                            aria-label={tUi('board:auto.deleteCustomTemplate', { v1: tpl.title })}
                            onClick={() => onDeleteCustomTemplate(tpl.id)}
                            className="p-1 text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <h3 className="text-sm font-semibold leading-snug">{tpl.title}</h3>
                    <p className="text-xs text-[var(--ab-muted)] leading-relaxed">
                      {tpl.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => onLaunchTemplate(tpl)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                      style={{ backgroundColor: 'var(--ab-accent)' }}
                    >{tUi('board:templates.useTemplate')}{' '}<ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <LinkToAgentButton
                      variant="compact"
                      testId={`template-link-agent-${tpl.id}`}
                      asset={{
                        id: tpl.id,
                        type: 'template',
                        title: tpl.title,
                        subtitle: `${tpl.category} · ${tpl.formatLabel}`,
                        payload: {
                          category: tpl.category,
                          format: tpl.formatLabel,
                          description: tpl.description,
                          structure: tpl.groupNames.join(' -> '),
                          prompt: tpl.starterPrompt,
                        },
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setPreviewTemplate(tpl)}
                      title={tUi('board:templates.previewGroupsAndPrompt')}
                      aria-label={tUi('board:auto.previewTemplate', { v1: tpl.title })}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-[var(--ab-border)] text-xs text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyPrompt(tpl)}
                      title={tUi('board:templates.copyStarterPrompt')}
                      className="inline-flex items-center justify-center px-2.5 py-2 rounded-xl border border-[var(--ab-border)] text-xs text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                    >
                      {copiedId === tpl.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Template Preview Modal */}
      {previewTemplate && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="ai-board-template-preview-modal"
          onForceClose={() => setPreviewTemplate(null)}
          lockScroll
        >
        <div
          className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/70 backdrop-blur-sm p-4`}
          onClick={() => setPreviewTemplate(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--ab-border)] shadow-2xl p-5 space-y-4"
            style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-mono text-sky-400 uppercase">
                  {previewTemplate.category} · {previewTemplate.formatLabel}
                </div>
                <h3 className="text-base font-bold mt-0.5">{previewTemplate.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                aria-label={tUi('board:templates.closeTemplatePreview')}
                className="p-1 text-[var(--ab-muted)] hover:text-[var(--ab-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--ab-muted)] leading-relaxed">
              {previewTemplate.description}
            </p>
            <div className="rounded-xl border border-[var(--ab-border)] p-3 bg-[var(--ab-surface-subtle)] space-y-2 text-xs">
              <div className="font-mono text-[10px] uppercase text-[var(--ab-muted)]">{tUi('board:templates.preWiredStarterArchitecture')}{' '}</div>
              <div>
                <strong>{tUi('board:templates.groups')}</strong> {previewTemplate.groupNames.join(' + ')}
              </div>
              <div>
                <strong>{tUi('board:templates.sampleCard')}</strong> {previewTemplate.sampleCardTitle}
              </div>
              <div>
                <strong>{tUi('board:templates.starterAgentPrompt')}</strong>
                <div className="mt-1 font-mono text-[11px] text-cyan-300">
                  {previewTemplate.starterPrompt}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--ab-border)] text-xs font-medium"
              >{tUi('board:templates.close')}{' '}</button>
              <button
                type="button"
                onClick={() => {
                  onLaunchTemplate(previewTemplate);
                  setPreviewTemplate(null);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--ab-accent)' }}
              >{tUi('board:templates.useTemplate')}{' '}<ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
        </OverlayPortal>
      )}
    </div>
  );
};
