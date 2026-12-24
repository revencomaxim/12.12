import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Film,
  Flame,
  Pin,
  PinOff,
  Plus,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildConceptFromReusableHook,
  filterReusableHooks,
  type ReusableHookSourceFilter,
  type ReusableIdeaHookItem,
} from '../utils/dmInboxHooksModel';
import type { DmTailoredConceptItem } from './InstagramDmInboxView';
import { VAULT_HOOK_CATEGORIES, type VaultHookCategory } from '../data/vaultHookBank';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface DmHooksLibraryPanelProps {
  hooks: ReusableIdeaHookItem[];
  pinnedIds: string[];
  onTogglePin: (hookId: string) => void;
  onCopyHook: (text: string, label?: string) => void;
  onSaveCustomHook: (params: { text: string; category: VaultHookCategory; psychologyTag?: string }) => void;
  onSaveHookToVault: (hook: ReusableIdeaHookItem) => void;
  onSendConceptToBoard: (payload: {
    concept: DmTailoredConceptItem;
    sourceUrl: string | null;
    senderNote: string | null;
    whyItWorked: string;
  }) => void;
  onOpenConceptInStudio: (payload: {
    concept: DmTailoredConceptItem;
    sourceUrl: string | null;
    senderNote: string | null;
    whyItWorked: string;
  }) => void;
  savedVaultTextsLower: Set<string>;
}

const SOURCE_FILTERS: ReadonlyArray<{ id: ReusableHookSourceFilter; label: string }> = [
  { id: 'all', label: 'All Hooks' },
  { id: 'pinned', label: 'Pinned' },
  { id: 'winning', label: 'Winning' },
  { id: 'dm', label: 'From DMs' },
  { id: 'vault', label: 'Hook Bank' },
];

function getSourceAccentClass(source: ReusableIdeaHookItem['source']): string {
  switch (source) {
    case 'winning_script':
      return 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300';
    case 'dm_pattern':
      return 'bg-[#38bdf8]/15 border-[#38bdf8]/35 text-[#7dd3fc]';
    case 'dm_hook':
      return 'bg-[#2BB3C0]/15 border-[#2BB3C0]/35 text-[#7DE3ED]';
    case 'custom':
      return 'bg-sky-500/10 border-[#38bdf8]/30 text-[#7dd3fc]';
    default:
      return 'bg-white/[0.05] border-white/[0.1] text-zinc-300';
  }
}

export const DmHooksLibraryPanel: React.FC<DmHooksLibraryPanelProps> = ({
  hooks,
  pinnedIds,
  onTogglePin,
  onCopyHook,
  onSaveCustomHook,
  onSaveHookToVault,
  onSendConceptToBoard,
  onOpenConceptInStudio,
  savedVaultTextsLower,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<ReusableHookSourceFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newHookText, setNewHookText] = useState('');
  const [newHookCategory, setNewHookCategory] = useState<VaultHookCategory>(
    'Curiosity Gap & Open Loop'
  );
  const [newHookTag, setNewHookTag] = useState('');

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const filteredHooks = useMemo(
    () =>
      filterReusableHooks(hooks, {
        query,
        sourceFilter,
        pinnedIds,
      }),
    [hooks, query, sourceFilter, pinnedIds]
  );

  const handleCopy = (item: ReusableIdeaHookItem) => {
    onCopyHook(item.text, 'Copied hook line to clipboard.');
    setCopiedId(item.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === item.id ? null : prev));
    }, 1600);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newHookText.trim();
    if (trimmed.length < 4) return;
    onSaveCustomHook({
      text: trimmed,
      category: newHookCategory,
      psychologyTag: newHookTag.trim() || undefined,
    });
    setNewHookText('');
    setNewHookTag('');
    setShowAddForm(false);
  };

  return (
    <div data-testid="dm-hooks-library-panel" className="space-y-4">
      {/* Toolbar: Search + Quick Save + Source Filters */}
      <div className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('workspace:dmHooks.searchSavedHooksWinningIdeas')}
              data-testid="dm-hooks-search-input"
              className="w-full min-h-[42px] pl-9 pr-9 rounded-xl bg-[#0B0C0E] border border-white/[0.1] focus:border-[#38bdf8] text-xs sm:text-sm text-zinc-100 placeholder-zinc-500 outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label={t('workspace:dmHooks.clearHookSearch')}
                onClick={() => setQuery('')}
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            data-testid="dm-hooks-add-toggle-btn"
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#38bdf8] hover:bg-[#38bdf8] text-[#0B0E11] text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('workspace:dmHooks.saveHookIdea')}</span>
          </button>
        </div>

        {/* Source filter chips */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5 max-w-full">
            {SOURCE_FILTERS.map((chip) => {
              const active = sourceFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setSourceFilter(chip.id)}
                  data-testid={`dm-hooks-filter-${chip.id}`}
                  className={`min-h-[34px] px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#38bdf8]/16 border-[#38bdf8]/45 text-[#7dd3fc] font-semibold'
                      : 'bg-[#0B0C0E] border-white/[0.08] text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
          <span className="text-[11px] font-mono text-zinc-500">
            {t('workspace:plurals.hooks', { count: filteredHooks.length })}{t('workspace:dmHooks.ready')}</span>
        </div>

        {/* Inline Quick-Save Hook Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddSubmit}
            data-testid="dm-hooks-add-form"
            className="pt-3 border-t border-white/[0.08] grid grid-cols-1 md:grid-cols-12 gap-2.5"
          >
            <input
              type="text"
              value={newHookText}
              onChange={(e) => setNewHookText(e.target.value)}
              placeholder={t('workspace:dmHooks.pasteAWinningHookOr')}
              data-testid="dm-hooks-new-text-input"
              required
              className="md:col-span-6 min-h-[42px] px-3 rounded-xl bg-[#0B0C0E] border border-white/[0.12] focus:border-[#38bdf8] text-xs sm:text-sm text-white placeholder-zinc-500 outline-none"
            />
            <select
              value={newHookCategory}
              onChange={(e) => setNewHookCategory(e.target.value as VaultHookCategory)}
              aria-label={t('workspace:dmHooks.hookCategory')}
              className="md:col-span-3 min-h-[42px] px-2.5 rounded-xl bg-[#0B0C0E] border border-white/[0.12] focus:border-[#38bdf8] text-xs text-zinc-200 outline-none"
            >
              {VAULT_HOOK_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <div className="md:col-span-3 flex items-center gap-2">
              <input
                type="text"
                value={newHookTag}
                onChange={(e) => setNewHookTag(e.target.value)}
                placeholder={t('workspace:dmHooks.tagOptional')}
                className="flex-1 min-w-0 min-h-[42px] px-2.5 rounded-xl bg-[#0B0C0E] border border-white/[0.12] focus:border-[#38bdf8] text-xs text-white placeholder-zinc-500 outline-none"
              />
              <button
                type="submit"
                data-testid="dm-hooks-save-new-btn"
                disabled={newHookText.trim().length < 4}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#38bdf8] hover:bg-[#38bdf8] text-[#0B0E11] text-xs font-semibold cursor-pointer disabled:opacity-40 shrink-0"
              >{t('workspace:dmHooks.save')}</button>
            </div>
          </form>
        )}
      </div>

      {/* Results Grid */}
      {filteredHooks.length === 0 ? (
        <div
          data-testid="dm-hooks-empty-state"
          className="rounded-2xl border border-dashed border-white/[0.12] bg-[#111419]/60 p-8 sm:p-10 text-center space-y-2.5"
        >
          <Sparkles className="w-6 h-6 text-[#8b5cf6] mx-auto" aria-hidden="true" />
          <h3 className="text-sm sm:text-base font-semibold text-zinc-100">
            {query || sourceFilter !== 'all'
              ? 'No saved hooks match that filter'
              : 'Your reusable hook vault is ready'}
          </h3>
          <p className="text-xs sm:text-sm text-zinc-400 max-w-md mx-auto leading-relaxed">
            {query || sourceFilter !== 'all'
              ? 'Clear your search or switch back to All Hooks to browse every saved opener.'
              : 'Save any hook right here, bookmark patterns from DM Reels, or log a Breakout result in Plan → Results to reuse winning lines in 1 tap.'}
          </p>
          {(query || sourceFilter !== 'all') ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSourceFilter('all');
              }}
              className="mt-1 inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-medium text-zinc-200 cursor-pointer"
            >{t('workspace:dmHooks.resetFilters')}</button>
          ) : (
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="mt-1 inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#38bdf8] hover:bg-[#38bdf8] text-[#0B0E11] text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />{t('workspace:dmHooks.saveFirstHook')}</button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filteredHooks.map((item) => {
            const isPinned = pinnedSet.has(item.id);
            const isCopied = copiedId === item.id;
            const isInVault =
              item.source === 'vault' ||
              item.source === 'custom' ||
              savedVaultTextsLower.has(item.text.toLowerCase());
            const concept = buildConceptFromReusableHook(item);

            return (
              <div
                key={item.id}
                data-testid={`dm-hook-card-${item.id}`}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-colors min-w-0 ${
                  isPinned
                    ? 'bg-[#151510] border-[#38bdf8]/40'
                    : 'bg-[#111419]/90 border-white/[0.08] hover:border-white/[0.16]'
                }`}
              >
                <div className="space-y-2.5 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono ${getSourceAccentClass(item.source)}`}
                      >
                        {item.source === 'winning_script' && (
                          <Flame className="w-2.5 h-2.5" aria-hidden="true" />
                        )}
                        {item.sourceLabel}
                      </span>
                      {item.metricLabel && (
                        <span className="text-[10.5px] font-mono text-emerald-300">
                          {item.metricLabel}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onTogglePin(item.id)}
                      aria-label={isPinned ? 'Unpin hook' : 'Pin hook'}
                      data-testid={`dm-hook-pin-${item.id}`}
                      className={`inline-flex items-center justify-center min-h-[32px] min-w-[32px] rounded-lg border transition-colors cursor-pointer shrink-0 ${
                        isPinned
                          ? 'bg-[#38bdf8]/20 border-[#38bdf8]/50 text-[#7dd3fc]'
                          : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white'
                      }`}
                    >
                      {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <p className="text-xs sm:text-sm text-zinc-100 leading-relaxed break-words">{t('workspace:dmHooks.ldquo')}{item.text}{t('workspace:dmHooks.rdquo')}</p>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                    <span className="truncate max-w-full">{item.category}</span>
                    {item.sourceUrl && (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-zinc-400 hover:text-[#38bdf8]"
                      >{t('workspace:dmHooks.source')}<ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Action row */}
                <div className="pt-2.5 border-t border-white/[0.07] space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenConceptInStudio({
                          concept,
                          sourceUrl: item.sourceUrl || null,
                          senderNote: item.title,
                          whyItWorked: `${item.sourceLabel} · ${item.category}`,
                        })
                      }
                      data-testid={`dm-hook-use-studio-${item.id}`}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2.5 rounded-lg bg-[#38bdf8] hover:bg-[#38bdf8] text-[#0B0E11] text-[11px] font-semibold cursor-pointer"
                    >
                      <Film className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{t('workspace:dmHooks.useInStudio')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSendConceptToBoard({
                          concept,
                          sourceUrl: item.sourceUrl || null,
                          senderNote: item.title,
                          whyItWorked: `${item.sourceLabel} · ${item.category}`,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 text-[11px] font-medium cursor-pointer"
                    >
                      <Send className="w-3 h-3 text-[#38bdf8] shrink-0" aria-hidden="true" />
                      <span>{t('workspace:dmHooks.toBoard')}</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(item)}
                      data-testid={`dm-hook-copy-${item.id}`}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-300">{t('workspace:dmHooks.copied')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-zinc-400" />
                          <span>{t('workspace:dmHooks.copyHook')}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isInVault}
                      onClick={() => onSaveHookToVault(item)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-[#7dd3fc] disabled:opacity-60 disabled:cursor-default cursor-pointer"
                    >
                      {isInVault ? (
                        <>
                          <Check className="w-3 h-3 text-[#38bdf8]" />
                          <span>{t('workspace:dmHooks.inVault')}</span>
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-3 h-3" />
                          <span>{t('workspace:dmHooks.saveToVault')}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
