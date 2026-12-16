import React, { useMemo, useState } from 'react';
import { Bookmark, Check, Search, Sparkles, X } from 'lucide-react';
import { OverlayPortal } from './OverlayPortal';
import {
  VAULT_HOOK_BANK,
  VAULT_HOOK_CATEGORIES,
  loadCustomVaultHooks,
  loadSavedVaultHookIds,
  type VaultHookCategory,
  type VaultHookItem,
} from '../data/vaultHookBank';
import type { SelectedHookBankItem } from '../types/scriptBrief';

export interface BriefHookBankPickerModalProps {
  isOpen: boolean;
  userId?: string;
  selectedHookId?: string | null;
  onClose: () => void;
  onSelectHook: (hook: SelectedHookBankItem) => void;
}

export const BriefHookBankPickerModal: React.FC<BriefHookBankPickerModalProps> = ({
  isOpen,
  userId = 'local-user',
  selectedHookId = null,
  onClose,
  onSelectHook,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<VaultHookCategory | 'ALL'>('ALL');
  const [activeTab, setActiveTab] = useState<'saved' | 'all'>('all');

  const { customHooks, savedIds, allHooks } = useMemo(() => {
    const custom = loadCustomVaultHooks(userId);
    const saved = new Set(loadSavedVaultHookIds(userId));
    const combined: VaultHookItem[] = [...custom, ...VAULT_HOOK_BANK];
    return {
      customHooks: custom,
      savedIds: saved,
      allHooks: combined,
    };
  }, [userId, isOpen]);

  const savedAndCustomCount = useMemo(() => {
    let count = 0;
    for (const h of allHooks) {
      if (h.isCustom || savedIds.has(h.id)) count += 1;
    }
    return count;
  }, [allHooks, savedIds]);

  const filteredHooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allHooks.filter((item) => {
      if (activeTab === 'saved' && !item.isCustom && !savedIds.has(item.id)) {
        return false;
      }
      if (activeCategory !== 'ALL' && item.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.template.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.psychologyTag.toLowerCase().includes(q)
      );
    });
  }, [allHooks, activeTab, activeCategory, searchQuery, savedIds]);

  if (!isOpen) return null;

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="brief-hook-bank-picker-modal"
      onForceClose={onClose}
      lockScroll
    >
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-[#04070A]/80 backdrop-blur-xs p-3 sm:p-6"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="brief-hook-bank-title"
          data-testid="brief-hook-bank-picker-modal"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl max-h-[82vh] flex flex-col bg-[#0B1014] border border-[#243742] rounded-xl shadow-2xl overflow-hidden text-[#F1F5F6]"
        >
          {/* Header */}
          <header className="px-4 py-3.5 border-b border-[#18242C] bg-[#090D11] flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Hook Bank</span>
              </div>
              <h3
                id="brief-hook-bank-title"
                className="text-sm sm:text-base font-bold text-[#F1F5F6]"
              >
                Pick a Hook Without Leaving Your Brief
              </h3>
            </div>
            <button
              type="button"
              aria-label="Close Hook Bank picker"
              data-testid="brief-hook-bank-close-btn"
              onClick={onClose}
              className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-[#1E2C35] bg-[#0F171D] text-[#8CA0AB] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/60 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          {/* Controls */}
          <div className="px-4 py-3 border-b border-[#18242C] bg-[#0D1318] space-y-2.5 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search
                  className="w-3.5 h-3.5 text-[#6D828D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search hook patterns, psychology, or keywords..."
                  data-testid="brief-hook-bank-search"
                  className="w-full pl-8 pr-3 py-1.5 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              <div className="inline-flex rounded-md border border-[#22313B] bg-[#070B0E] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setActiveTab('all')}
                  className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                    activeTab === 'all'
                      ? 'bg-[#12323A] text-[#E6FAFC] font-semibold'
                      : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                  }`}
                >
                  All ({allHooks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('saved')}
                  className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                    activeTab === 'saved'
                      ? 'bg-[#12323A] text-[#E6FAFC] font-semibold'
                      : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                  }`}
                >
                  Saved &amp; Custom ({savedAndCustomCount})
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setActiveCategory('ALL')}
                className={`px-2.5 py-1 rounded-full text-[11px] border whitespace-nowrap transition-colors cursor-pointer ${
                  activeCategory === 'ALL'
                    ? 'bg-[#F28C28]/15 border-[#F28C28]/60 text-[#FDE68A] font-semibold'
                    : 'bg-[#090E12] border-[#22323C] text-[#9FB1BA] hover:text-[#F1F5F6]'
                }`}
              >
                All Categories
              </button>
              {VAULT_HOOK_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-2.5 py-1 rounded-full text-[11px] border whitespace-nowrap transition-colors cursor-pointer ${
                    activeCategory === cat
                      ? 'bg-[#F28C28]/15 border-[#F28C28]/60 text-[#FDE68A] font-semibold'
                      : 'bg-[#090E12] border-[#22323C] text-[#9FB1BA] hover:text-[#F1F5F6]'
                  }`}
                >
                  {cat.split('&')[0].trim()}
                </button>
              ))}
            </div>
          </div>

          {/* Hook List */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
            {filteredHooks.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <p className="text-xs font-medium text-[#A2B3BC]">
                  {activeTab === 'saved' && savedAndCustomCount === 0
                    ? 'No saved or custom hooks yet — switch to "All" to browse proven patterns.'
                    : 'No hooks match your current filter.'}
                </p>
                {activeTab === 'saved' && savedAndCustomCount === 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('all')}
                    className="text-xs text-[#2BB3C0] hover:underline cursor-pointer"
                  >
                    Browse all {allHooks.length} hooks
                  </button>
                )}
              </div>
            ) : (
              filteredHooks.slice(0, 60).map((hook) => {
                const isSelected = selectedHookId === hook.id;
                const isBookmarked = hook.isCustom || savedIds.has(hook.id);
                return (
                  <button
                    key={hook.id}
                    type="button"
                    data-testid={`brief-hook-bank-item-${hook.id}`}
                    onClick={() => {
                      onSelectHook({
                        id: hook.id,
                        title: hook.psychologyTag,
                        text: hook.template,
                        category: hook.category,
                        psychologyTag: hook.psychologyTag,
                      });
                      onClose();
                    }}
                    className={`w-full text-left rounded-lg border p-3 transition-colors cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-[#112A32] border-[#2BB3C0] text-[#F1F5F6]'
                        : 'bg-[#0F161B] border-[#1D2B34] hover:border-[#2BB3C0]/60 text-[#E2EBEE]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs sm:text-[13px] font-medium leading-snug text-[#F1F5F6]">
                        {hook.template}
                      </p>
                      {isSelected && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2BB3C0]/20 text-[#7DE3ED] text-[10px] font-semibold shrink-0">
                          <Check className="w-3 h-3" />
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#8CA0AB]">
                      <span className="px-1.5 py-0.5 rounded bg-[#142028] border border-[#22323C] text-[#B8C7CF]">
                        {hook.psychologyTag}
                      </span>
                      <span>·</span>
                      <span>{hook.category}</span>
                      {isBookmarked && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 text-[#F28C28] font-medium">
                            <Sparkles className="w-2.5 h-2.5" />
                            {hook.isCustom ? 'Custom' : 'Saved'}
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Footer */}
          <footer className="px-4 py-2.5 border-t border-[#18242C] bg-[#090D11] flex items-center justify-between text-[11px] text-[#7D939E] shrink-0">
            <span>
              {customHooks.length > 0
                ? `${customHooks.length} custom hook${customHooks.length === 1 ? '' : 's'} loaded`
                : 'Select any hook to apply it directly into Q4'}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded border border-[#22323C] bg-[#10181E] text-[#C6D4DB] hover:text-[#F1F5F6] cursor-pointer"
            >
              Done
            </button>
          </footer>
        </div>
      </div>
    </OverlayPortal>
  );
};
