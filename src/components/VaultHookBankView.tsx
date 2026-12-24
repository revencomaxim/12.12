import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Film,
  Filter,
  Layers,
  Loader2,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  VAULT_HOOK_BANK,
  VAULT_HOOK_CATEGORIES,
  countSavedOrCustomHooks,
  filterVaultHooks,
  loadCustomVaultHooks,
  loadSavedVaultHookIds,
  parseHookTemplateSegments,
  reconcileSavedHookIds,
  sanitizeAdaptedHookVariants,
  saveCustomVaultHooks,
  saveSavedVaultHookIds,
  type AdaptedHookResultItem,
  type AdaptedHookVariation,
  type VaultHookCategory,
  type VaultHookItem,
} from '../data/vaultHookBank';
import { PRODUCTION_FORMAT_META } from '../utils/productionFormatUtils';
import type { ProductionFormat } from '../types/script';
import { aiFetch, getActiveRoutingProfileId } from '../utils/aiClientUtils';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import {
  HOOK_BANK_PAGE_SIZE,
  getHookAdaptUiCopy,
  sliceHookBankBatch,
} from '../utils/hookBankUtils';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface QuickPickSubjectChip {
  id: string;
  label: string;
  subject: string;
  sourceType: 'script' | 'blueprint' | 'note';
  productionFormat?: ProductionFormat;
}

export interface VaultHookBankViewProps {
  userId: string;
  defaultProductionFormat?: ProductionFormat;
  voiceDnaSummary?: string;
  cameraGearSummary?: string;
  nicheSummary?: string;
  contentOutputLanguage?: string;
  tabooWords?: string[];
  quickPickSubjects?: QuickPickSubjectChip[];
  onSendToBoard: (payload: {
    title: string;
    content: string;
    categoryTag: string;
    productionFormat: ProductionFormat;
  }) => void;
  onOpenInProductionStudio: (payload: {
    subject: string;
    variation: AdaptedHookVariation;
    sourceTemplate: string;
    category: VaultHookCategory;
    productionFormat: ProductionFormat;
  }) => void;
  onNotify?: (message: string) => void;
  externalCategoryFilter?: VaultHookCategory | 'All';
  onCategoryFilterChange?: (nextCategory: VaultHookCategory | 'All') => void;
}

const FORMAT_FILTER_OPTIONS: Array<{
  id: ProductionFormat | 'All';
  label: string;
}> = [
  { id: 'All', label: 'All Formats' },
  { id: 'talking_head', label: 'Spoken' },
  { id: 'voiceover_broll', label: 'Voiceover' },
  { id: 'text_over_broll', label: 'Text-Over-B-Roll' },
  { id: 'cinematic_visual', label: 'Cinematic Visual' },
];

const ADAPT_FORMAT_OPTIONS: Array<{
  id: ProductionFormat;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'cinematic_visual',
    label: 'Cinematic Visual',
    subtitle: 'Silent visual opening + on-screen text + foley (zero spoken dialogue)',
  },
  {
    id: 'talking_head',
    label: 'Spoken (Talking Head)',
    subtitle: 'Direct-to-lens spoken hook + visual framing cue',
  },
  {
    id: 'voiceover_broll',
    label: 'Voiceover + B-Roll',
    subtitle: 'Crisp narration line synced over intentional B-roll sequence',
  },
  {
    id: 'text_over_broll',
    label: 'Text-Over-B-Roll',
    subtitle: 'Punchy on-screen kinetic hook over silent/foley visual shots',
  },
];

export const VaultHookBankView: React.FC<VaultHookBankViewProps> = ({
  userId,
  defaultProductionFormat = 'cinematic_visual',
  voiceDnaSummary = '',
  cameraGearSummary = '',
  nicheSummary = '',
  contentOutputLanguage = '',
  tabooWords = [],
  quickPickSubjects = [],
  onSendToBoard,
  onOpenInProductionStudio,
  onNotify,
  externalCategoryFilter,
  onCategoryFilterChange,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategoryState] = useState<VaultHookCategory | 'All'>(() => {
    if (
      externalCategoryFilter &&
      (externalCategoryFilter === 'All' ||
        (VAULT_HOOK_CATEGORIES as readonly string[]).includes(externalCategoryFilter))
    ) {
      return externalCategoryFilter;
    }
    return 'All';
  });
  const setSelectedCategory = useCallback(
    (next: VaultHookCategory | 'All') => {
      setSelectedCategoryState(next);
      onCategoryFilterChange?.(next);
    },
    [onCategoryFilterChange]
  );

  useEffect(() => {
    if (!externalCategoryFilter) return;
    const isValid =
      externalCategoryFilter === 'All' ||
      (VAULT_HOOK_CATEGORIES as readonly string[]).includes(externalCategoryFilter);
    const normalized: VaultHookCategory | 'All' = isValid ? externalCategoryFilter : 'All';
    if (normalized !== selectedCategory) {
      setSelectedCategoryState(normalized);
    }
  }, [externalCategoryFilter]);

  const [selectedFormat, setSelectedFormat] = useState<ProductionFormat | 'All'>('All');
  const [onlySavedOrCustom, setOnlySavedOrCustom] = useState(false);
  const [visibleCount, setVisibleCount] = useState(HOOK_BANK_PAGE_SIZE);

  const [customHooks, setCustomHooks] = useState<VaultHookItem[]>(() =>
    loadCustomVaultHooks(userId),
  );
  const [savedHookIds, setSavedHookIds] = useState<string[]>(() => {
    const initialCustom = loadCustomVaultHooks(userId);
    const rawSaved = loadSavedVaultHookIds(userId);
    const reconciled = reconcileSavedHookIds(rawSaved, [...initialCustom, ...VAULT_HOOK_BANK]);
    if (reconciled.length !== rawSaved.length) {
      saveSavedVaultHookIds(userId, reconciled);
    }
    return reconciled;
  });
  const [selectedHookIds, setSelectedHookIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add Custom Hook Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newHookTemplate, setNewHookTemplate] = useState('');
  const [newHookCategory, setNewHookCategory] = useState<VaultHookCategory>(
    'Speed-Teach & Compressed Value',
  );
  const [newHookPsychologyTag, setNewHookPsychologyTag] = useState('Custom Pattern');
  const [newHookFormats, setNewHookFormats] = useState<ProductionFormat[]>([
    'talking_head',
    'voiceover_broll',
    'text_over_broll',
    'cinematic_visual',
  ]);

  // Adapt Modal state & focus restoration refs
  const adaptTriggerRef = useRef<HTMLButtonElement | null>(null);
  const addCustomHookTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [isAdaptModalOpen, setIsAdaptModalOpen] = useState(false);
  const [adaptTargetHooks, setAdaptTargetHooks] = useState<VaultHookItem[]>([]);
  const [adaptSubject, setAdaptSubject] = useState('');
  const [adaptFormat, setAdaptFormat] = useState<ProductionFormat>(defaultProductionFormat);
  const [useVoiceDna, setUseVoiceDna] = useState(true);
  const [isAdapting, setIsAdapting] = useState(false);
  const [adaptError, setAdaptError] = useState<string | null>(null);
  const [adaptedResults, setAdaptedResults] = useState<AdaptedHookResultItem[]>([]);

  const closeAddModal = useCallback(() => {
    setIsAddModalOpen(false);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => addCustomHookTriggerRef.current?.focus());
    }
  }, []);

  const closeAdaptModal = useCallback(() => {
    setIsAdaptModalOpen(false);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => adaptTriggerRef.current?.focus());
    }
  }, []);

  useEffect(() => {
    if ((!isAddModalOpen && !isAdaptModalOpen) || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (isAdaptModalOpen) {
          closeAdaptModal();
        } else if (isAddModalOpen) {
          closeAddModal();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isAddModalOpen, isAdaptModalOpen, closeAddModal, closeAdaptModal]);

  useEffect(() => {
    const nextCustom = loadCustomVaultHooks(userId);
    const rawSaved = loadSavedVaultHookIds(userId);
    const nextSaved = reconcileSavedHookIds(rawSaved, [...nextCustom, ...VAULT_HOOK_BANK]);
    if (nextSaved.length !== rawSaved.length) {
      saveSavedVaultHookIds(userId, nextSaved);
    }
    setCustomHooks(nextCustom);
    setSavedHookIds(nextSaved);
  }, [userId]);

  useEffect(() => {
    if (!isAdaptModalOpen) {
      setAdaptFormat(defaultProductionFormat);
    }
  }, [defaultProductionFormat, isAdaptModalOpen]);

  const allHooks = useMemo<VaultHookItem[]>(
    () => [...customHooks, ...VAULT_HOOK_BANK],
    [customHooks],
  );

  const savedSet = useMemo(() => new Set(savedHookIds), [savedHookIds]);

  const filteredHooks = useMemo(
    () =>
      filterVaultHooks(allHooks, {
        query: searchQuery,
        category: selectedCategory,
        format: selectedFormat,
        onlySavedOrCustom,
        savedHookIds: savedSet,
      }),
    [allHooks, searchQuery, selectedCategory, selectedFormat, onlySavedOrCustom, savedSet],
  );

  useEffect(() => {
    setVisibleCount(HOOK_BANK_PAGE_SIZE);
  }, [searchQuery, selectedCategory, selectedFormat, onlySavedOrCustom]);

  const {
    visibleItems: visibleHooks,
    hasMore: hasMoreHooks,
  } = useMemo(
    () => sliceHookBankBatch(filteredHooks, visibleCount),
    [filteredHooks, visibleCount],
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const h of allHooks) {
      counts.set(h.category, (counts.get(h.category) || 0) + 1);
    }
    return counts;
  }, [allHooks]);

  const handleToggleSaveHook = useCallback(
    (hookId: string) => {
      setSavedHookIds((prev) => {
        const exists = prev.includes(hookId);
        const next = exists ? prev.filter((id) => id !== hookId) : [...prev, hookId];
        saveSavedVaultHookIds(userId, next);
        return next;
      });
    },
    [userId],
  );

  const handleToggleSelectHook = useCallback((hookId: string) => {
    setSelectedHookIds((prev) => {
      if (prev.includes(hookId)) {
        return prev.filter((id) => id !== hookId);
      }
      if (prev.length >= 5) {
        return [...prev.slice(1), hookId];
      }
      return [...prev, hookId];
    });
  }, []);

  const handleCopyText = useCallback(
    (id: string, text: string) => {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      setCopiedId(id);
      onNotify?.('Hook copied to clipboard');
      setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 1800);
    },
    [onNotify],
  );

  const handleCreateCustomHook = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = newHookTemplate.trim();
      if (!trimmed) return;
      const created: VaultHookItem = {
        id: `custom-${Date.now()}`,
        category: newHookCategory,
        template: trimmed,
        formats:
          newHookFormats.length > 0
            ? newHookFormats
            : ['talking_head', 'voiceover_broll', 'text_over_broll', 'cinematic_visual'],
        psychologyTag: newHookPsychologyTag.trim() || 'Custom Pattern',
        isCustom: true,
        createdAt: new Date().toISOString(),
      };
      const nextCustom = [created, ...customHooks];
      setCustomHooks(nextCustom);
      saveCustomVaultHooks(userId, nextCustom);
      const nextSaved = Array.from(new Set([created.id, ...savedHookIds]));
      setSavedHookIds(nextSaved);
      saveSavedVaultHookIds(userId, nextSaved);

      setNewHookTemplate('');
      setNewHookPsychologyTag('Custom Pattern');
      setIsAddModalOpen(false);
      onNotify?.('Custom hook added to your Vault Hook Bank');
    },
    [
      newHookTemplate,
      newHookCategory,
      newHookFormats,
      newHookPsychologyTag,
      customHooks,
      userId,
      savedHookIds,
      onNotify,
    ],
  );

  const handleDeleteCustomHook = useCallback(
    (hookId: string) => {
      const nextCustom = customHooks.filter((h) => h.id !== hookId);
      setCustomHooks(nextCustom);
      saveCustomVaultHooks(userId, nextCustom);
      setSavedHookIds((prevSaved) => {
        const nextSaved = prevSaved.filter((id) => id !== hookId);
        saveSavedVaultHookIds(userId, nextSaved);
        return nextSaved;
      });
      setSelectedHookIds((prev) => prev.filter((id) => id !== hookId));
      onNotify?.('Custom hook removed');
    },
    [customHooks, userId, onNotify],
  );

  const openAdaptModalForHooks = useCallback(
    (hooks: VaultHookItem[], triggerEl?: HTMLButtonElement | null) => {
      if (hooks.length === 0) return;
      if (triggerEl) {
        adaptTriggerRef.current = triggerEl;
      }
      setAdaptTargetHooks(hooks.slice(0, 5));
      // If all target hooks are silent/cinematic-only, default to cinematic_visual
      const firstHook = hooks[0];
      if (
        firstHook &&
        firstHook.formats.includes('cinematic_visual') &&
        !firstHook.formats.includes('talking_head')
      ) {
        setAdaptFormat('cinematic_visual');
      } else if (selectedFormat !== 'All') {
        setAdaptFormat(selectedFormat);
      } else {
        setAdaptFormat(defaultProductionFormat);
      }
      if (!adaptSubject.trim()) {
        const ownScriptChip = quickPickSubjects.find((c) => c.sourceType === 'script');
        if (ownScriptChip) {
          setAdaptSubject(ownScriptChip.subject);
        }
      }
      setAdaptError(null);
      setAdaptedResults([]);
      setIsAdaptModalOpen(true);
    },
    [selectedFormat, defaultProductionFormat, adaptSubject, quickPickSubjects],
  );

  const handleRunAdaptation = useCallback(async () => {
    const cleanSubject =
      adaptSubject.trim() ||
      nicheSummary.trim() ||
      'your core creator topic';
    if (adaptTargetHooks.length === 0) return;

    setIsAdapting(true);
    setAdaptError(null);

    try {
      const response = await aiFetch('/api/vault/adapt-hooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hooks: adaptTargetHooks.map((h) => ({
            id: h.id,
            category: h.category,
            template: h.template,
            psychologyTag: h.psychologyTag,
            formats: h.formats,
          })),
          subject: cleanSubject,
          productionFormat: adaptFormat,
          applyVoiceDna: useVoiceDna,
          useVoiceDna,
          voiceDnaSummary: useVoiceDna ? voiceDnaSummary : '',
          cameraGearSummary: useVoiceDna ? cameraGearSummary : '',
          nicheSummary: useVoiceDna ? nicheSummary : '',
          contentOutputLanguage: useVoiceDna ? contentOutputLanguage : '',
          tabooWords: useVoiceDna ? tabooWords : [],
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Adaptation engine encountered an issue.');
      }

      const rawItems = Array.isArray(data?.results) ? data.results : [];
      const normalized: AdaptedHookResultItem[] = adaptTargetHooks.map((sourceHook, idx) => {
        const matched =
          rawItems.find((r: any) => r?.sourceHookId === sourceHook.id) || rawItems[idx] || {};
        return {
          sourceHookId: sourceHook.id,
          sourceTemplate: sourceHook.template,
          category: sourceHook.category,
          psychologyTag: sourceHook.psychologyTag,
          variations: sanitizeAdaptedHookVariants(
            matched.variations,
            adaptFormat,
            cleanSubject,
            sourceHook,
          ),
        };
      });

      setAdaptedResults(normalized);
    } catch (err: any) {
      // Fallback deterministic local adaptation so the user is never blocked even if offline
      const cleanSub =
        adaptSubject.trim() ||
        nicheSummary.trim() ||
        'solo cinematic lighting & camera movement';
      const fallbackNormalized: AdaptedHookResultItem[] = adaptTargetHooks.map((sourceHook) => ({
        sourceHookId: sourceHook.id,
        sourceTemplate: sourceHook.template,
        category: sourceHook.category,
        psychologyTag: sourceHook.psychologyTag,
        variations: sanitizeAdaptedHookVariants([], adaptFormat, cleanSub, sourceHook),
      }));
      setAdaptedResults(fallbackNormalized);
      setAdaptError(null);
    } finally {
      setIsAdapting(false);
    }
  }, [
    adaptSubject,
    nicheSummary,
    adaptTargetHooks,
    adaptFormat,
    useVoiceDna,
    voiceDnaSummary,
    cameraGearSummary,
  ]);

  const handleSaveVariationToVault = useCallback(
    (item: AdaptedHookResultItem, variation: AdaptedHookVariation) => {
      const created: VaultHookItem = {
        id: `custom-adapted-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category: item.category,
        template: variation.hookText,
        formats: [adaptFormat],
        psychologyTag: `${item.psychologyTag} · ${variation.style}`,
        isCustom: true,
        createdAt: new Date().toISOString(),
      };
      const nextCustom = [created, ...customHooks];
      setCustomHooks(nextCustom);
      saveCustomVaultHooks(userId, nextCustom);
      const nextSaved = Array.from(new Set([created.id, ...savedHookIds]));
      setSavedHookIds(nextSaved);
      saveSavedVaultHookIds(userId, nextSaved);
      onNotify?.('Adapted hook saved to your Vault Hook Bank');
    },
    [adaptFormat, customHooks, userId, savedHookIds, onNotify],
  );

  return (
    <div
      className="space-y-5"
      data-testid="vault-hook-bank-view"
    >
      {/* Top Luxury Monochrome Header & Controls */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#121417] p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#38bdf8]/30 bg-[#38bdf8]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#38bdf8]">{t('explore:vaultHookBank.n210StructuralArchetypes')}{' '}</span>
              <span className="font-mono text-[11px] text-zinc-500">{t('explore:vaultHookBank.n10CategoriesFormatAdaptiveVoiceDna')}{' '}</span>
            </div>
            <h2 className="mt-2 text-lg font-semibold tracking-tight text-zinc-100 sm:text-xl">{t('explore:vaultHookBank.vaultHookBankSubjectAdaptationEngine')}{' '}</h2>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-zinc-400">{t('explore:vaultHookBank.search210ProvenFillInThe')}{' '}<span className="text-zinc-200 font-medium">{t('explore:vaultHookBank.adapt')}</span>{' '}{t('explore:vaultHookBank.toRewriteEvery')}{' '}
              <span className="font-mono text-[#38bdf8]">{t('explore:vaultHookBank.bracketed')}</span>{' '}{t('explore:vaultHookBank.variableIntoReadyToShootLines')}{' '}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {selectedHookIds.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  const picked = allHooks.filter((h) => selectedHookIds.includes(h.id));
                  openAdaptModalForHooks(picked, e.currentTarget);
                }}
                data-testid="vault-adapt-selected-btn"
                className="inline-flex items-center gap-2 rounded-xl border border-[#38bdf8]/40 bg-[#38bdf8] px-4 py-2.5 text-xs font-semibold text-[#0B0C0E] transition hover:bg-[#7dd3fc]"
              >
                <Wand2 className="h-3.5 w-3.5" />{t('explore:vaultHookBank.adaptSelected')}{selectedHookIds.length}/5)
              </button>
            )}
            <button
              ref={addCustomHookTriggerRef}
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              data-testid="vault-add-custom-hook-btn"
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-white/[0.10] bg-white/[0.04] px-4 py-2.5 text-xs font-medium text-zinc-100 transition hover:border-white/[0.18] hover:bg-white/[0.08] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-[#38bdf8] shrink-0" />{t('explore:vaultHookBank.addCustomHook')}{' '}</button>
          </div>
        </div>

        {/* Search & Format Filter Bar */}
        <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 min-w-[260px] lg:max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('explore:vaultHookBank.search210HooksByTemplateWording')}
              data-testid="vault-hook-search-input"
              className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C0E] py-2.5 pl-10 pr-9 text-base md:text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-[#38bdf8]/50 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                aria-label={t('explore:vaultHookBank.clearHookSearch')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {FORMAT_FILTER_OPTIONS.map((opt) => {
              const active = selectedFormat === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedFormat(opt.id)}
                  data-testid={`vault-format-filter-${opt.id}`}
                  className={`rounded-lg border px-3 py-1.5 text-[11px] font-medium transition ${
                    active
                      ? 'border-[#38bdf8]/40 bg-[#38bdf8]/15 text-[#F3F4F6]'
                      : 'border-white/[0.08] bg-[#0B0C0E] text-zinc-400 hover:border-white/[0.14] hover:text-zinc-200'
                  }`}
                >
                  {t(`explore:vaultHooks.formatFilters.${opt.id}`)}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setOnlySavedOrCustom((prev) => !prev)}
              data-testid="vault-filter-saved-custom"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition ${
                onlySavedOrCustom
                  ? 'border-[#38bdf8]/40 bg-[#38bdf8]/15 text-[#38bdf8]'
                  : 'border-white/[0.08] bg-[#0B0C0E] text-zinc-400 hover:border-white/[0.14] hover:text-zinc-200'
              }`}
            >
              <Bookmark className="h-3 w-3" />{t('explore:vaultHookBank.savedCustom')}{countSavedOrCustomHooks(savedHookIds, customHooks, allHooks)})
            </button>
          </div>
        </div>

        {/* 10 Category Filter Pills */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-4">
          <button
            type="button"
            onClick={() => setSelectedCategory('All')}
            data-testid="vault-category-all"
            className={`rounded-lg border px-3 py-1.5 text-[11px] font-medium transition ${
              selectedCategory === 'All'
                ? 'border-white/25 bg-white/[0.10] text-white'
                : 'border-white/[0.06] bg-[#0B0C0E] text-zinc-400 hover:border-white/[0.14] hover:text-zinc-200'
            }`}
          >{t('explore:vaultHookBank.allCategories')}{allHooks.length})
          </button>
          {VAULT_HOOK_CATEGORIES.map((category, idx) => {
            const active = selectedCategory === category;
            const count = categoryCounts.get(category) || 0;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                data-testid={`vault-category-pill-${idx + 1}`}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  active
                    ? 'border-[#38bdf8]/45 bg-[#38bdf8]/15 text-[#F3F4F6]'
                    : 'border-white/[0.06] bg-[#0B0C0E] text-zinc-400 hover:border-white/[0.14] hover:text-zinc-200'
                }`}
              >
                <span className="mr-1 font-mono text-[10px] text-zinc-500">{idx + 1}.</span>
                {category}
                <span className="ml-1.5 font-mono text-[10px] text-zinc-500">({count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Results Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <Filter className="h-3.5 w-3.5 text-zinc-500" />
          <span>{t('explore:vaultHookBank.showing')}{' '}<strong className="font-mono text-zinc-100">{visibleHooks.length}</strong>{' '}{t('explore:vaultHookBank.of')}{' '}
            <strong className="font-mono text-zinc-200">{filteredHooks.length}</strong>{' '}
            {filteredHooks.length === allHooks.length
              ? t('explore:auto.hookStructures')
              : t('explore:auto.matchingHookStructuresTotal', { v1: allHooks.length })}
          </span>
          {(selectedCategory !== 'All' ||
            selectedFormat !== 'All' ||
            onlySavedOrCustom ||
            searchQuery.trim()) && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('All');
                setSelectedFormat('All');
                setOnlySavedOrCustom(false);
                setSearchQuery('');
              }}
              className="ml-2 text-[11px] text-[#38bdf8] underline-offset-2 hover:underline"
            >{t('explore:vaultHookBank.resetFilters')}{' '}</button>
          )}
        </div>

        {selectedHookIds.length > 0 && (
          <div className="flex items-center gap-3 text-xs">
            <span className="text-zinc-400">
              {selectedHookIds.length}{' '}{t('explore:vaultHookBank.selectedForBatchAdaptation')}{' '}</span>
            <button
              type="button"
              onClick={() => setSelectedHookIds([])}
              className="text-zinc-500 hover:text-zinc-300"
            >{t('explore:vaultHookBank.clearSelection')}{' '}</button>
          </div>
        )}
      </div>

      {/* Hook Cards Grid */}
      {filteredHooks.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.08] bg-[#121417] p-12 text-center">
          <p className="text-sm font-medium text-zinc-200">{t('explore:vaultHookBank.noHookTemplatesMatchYourCurrent')}</p>
          <p className="mt-1 text-xs text-zinc-500">{t('explore:vaultHookBank.tryClearingYourSearchQueryOr')}{' '}</p>
        </div>
      ) : (
        <>
          <div
            className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
            data-testid="vault-hook-cards-grid"
          >
            {visibleHooks.map((hook) => {
              const segments = parseHookTemplateSegments(hook.template);
              const isSaved = savedSet.has(hook.id);
              const isSelected = selectedHookIds.includes(hook.id);
              const isCopied = copiedId === hook.id;

              return (
                <div
                  key={hook.id}
                  data-testid={`vault-hook-card-${hook.id}`}
                  className={`group flex flex-col justify-between rounded-2xl border p-4 transition ${
                    isSelected
                      ? 'border-[#38bdf8]/50 bg-[#16191E]'
                      : 'border-white/[0.08] bg-[#111419]/90 hover:border-white/[0.15]'
                  }`}
                >
                  <div>
                    {/* Card Top Meta Row */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleSelectHook(hook.id)}
                          title={t('explore:vaultHookBank.selectForBatchAdaptationUpTo')}
                          className={`inline-flex h-5 w-5 items-center justify-center rounded border text-[10px] transition cursor-pointer shrink-0 ${
                            isSelected
                              ? 'border-[#38bdf8] bg-[#38bdf8] text-[#0B0C0E]'
                              : 'border-white/[0.14] bg-[#0B0C0E] text-transparent hover:border-white/30'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <span className="font-mono text-[10px] text-zinc-500 whitespace-nowrap shrink-0">
                          {hook.isCustom ? 'CUSTOM' : hook.id.toUpperCase()}
                        </span>
                        <span className="rounded border border-white/[0.08] bg-[#0B0C0E] px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                          {hook.psychologyTag}
                        </span>
                      </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleToggleSaveHook(hook.id)}
                        title={isSaved ? t('explore:auto.removeFromSavedHooks') : t('explore:auto.saveHookToBookmarks')}
                        className={`rounded-lg p-1.5 transition ${
                          isSaved
                            ? 'text-[#38bdf8] hover:bg-white/[0.06]'
                            : 'text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-300'
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" fill={isSaved ? 'currentColor' : 'none'} />
                      </button>
                      {hook.isCustom && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomHook(hook.id)}
                          title={t('explore:vaultHookBank.deleteCustomHook')}
                          className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Category label */}
                  <div className="mt-2 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                    {hook.category}
                  </div>

                  {/* Template with highlighted [BRACKETED] placeholders */}
                  <p className="mt-2.5 text-[13px] leading-relaxed text-zinc-100">
                    {segments.map((seg, i) =>
                      seg.isPlaceholder ? (
                        <span
                          key={i}
                          className="mx-0.5 inline-block rounded border border-[#38bdf8]/30 bg-[#38bdf8]/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#38bdf8]"
                        >
                          {seg.text}
                        </span>
                      ) : (
                        <span key={i}>{seg.text}</span>
                      ),
                    )}
                  </p>
                </div>

                {/* Card Footer: Format compatibility + Actions */}
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                  <div className="flex flex-wrap items-center gap-1">
                    {hook.formats.map((fmt) => (
                      <span
                        key={fmt}
                        className="rounded border border-white/[0.06] bg-[#0B0C0E] px-1.5 py-0.5 font-mono text-[9px] text-zinc-400"
                      >
                        {PRODUCTION_FORMAT_META[fmt]?.shortLabel || fmt}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyText(hook.id, hook.template)}
                      title={t('explore:vaultHookBank.copyRawTemplate')}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0B0C0E] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-white/[0.16] hover:text-white"
                    >
                      {isCopied ? (
                        <Check className="h-3 w-3 text-[#38bdf8]" />
                      ) : (
                        <Copy className="h-3 w-3 text-zinc-400" />
                      )}
                      {isCopied ? t('explore:referenceVault.copied') : t('explore:auto.copy')}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => openAdaptModalForHooks([hook], e.currentTarget)}
                      data-testid={`vault-adapt-hook-btn-${hook.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#38bdf8]/35 bg-[#38bdf8]/15 px-3 py-1.5 text-[11px] font-semibold text-[#F3F4F6] transition hover:border-[#38bdf8] hover:bg-[#38bdf8] hover:text-[#0B0C0E]"
                    >
                      <Wand2 className="h-3 w-3" />{t('explore:vaultHookBank.adapt')}{' '}</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {hasMoreHooks && (
          <div
            data-testid="vault-hook-pagination-bar"
            className="flex flex-wrap items-center justify-center gap-3 pt-2"
          >
            <button
              type="button"
              data-testid="vault-hook-load-more-btn"
              onClick={() => setVisibleCount((prev) => prev + HOOK_BANK_PAGE_SIZE)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#38bdf8]/40 bg-[#38bdf8]/15 px-4 py-2 text-xs font-semibold text-[#7dd3fc] hover:bg-[#38bdf8]/25 transition-colors cursor-pointer whitespace-nowrap"
            >{t('explore:vaultHookBank.loadMoreHooksShowing')}{' '}{visibleHooks.length}{' '}{t('explore:vaultHookBank.of')}{' '}{filteredHooks.length})
            </button>
            <button
              type="button"
              data-testid="vault-hook-show-all-btn"
              onClick={() => setVisibleCount(filteredHooks.length)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#111419]/90 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:text-white hover:border-white/[0.18] transition-colors cursor-pointer whitespace-nowrap"
            >{t('explore:vaultHookBank.showAll')}{filteredHooks.length})
            </button>
          </div>
        )}
        </>
      )}

      {/* =====================================================================
          PORTALED MODAL 1: + Add Custom Hook
          ===================================================================== */}
      {isAddModalOpen && (
        <OverlayPortal tier="MODAL_DIALOG" overlayId="vault-add-custom-hook-modal" onForceClose={closeAddModal} lockScroll>
          <div
            className={`fixed inset-0 ${LAYER_CLASS.MODAL_BACKDROP} flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm`}
            onClick={closeAddModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('explore:vaultHookBank.addCustomHookTemplate')}
              className={`relative w-full max-w-lg rounded-2xl border border-white/[0.10] bg-[#121417] p-6 text-zinc-100 shadow-2xl ${LAYER_CLASS.MODAL_DIALOG}`}
              onClick={(e) => e.stopPropagation()}
              data-testid="vault-add-custom-hook-modal"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#38bdf8]">{t('explore:vaultHookBank.personalHookVault')}{' '}</span>
                  <h3 className="mt-0.5 text-base font-semibold text-zinc-100">{t('explore:vaultHookBank.addCustomHookTemplate')}{' '}</h3>
                </div>
                <button
                  type="button"
                  aria-label={t('explore:vaultHookBank.closeAddCustomHookModal')}
                  onClick={closeAddModal}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleCreateCustomHook} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-300">{t('explore:vaultHookBank.hookTemplateUse')}{' '}<span className="font-mono text-[#38bdf8]">{t('explore:vaultHookBank.brackets')}</span>{' '}{t('explore:vaultHookBank.forAdaptableVariables')}{' '}</label>
                  <textarea
                    rows={3}
                    value={newHookTemplate}
                    onChange={(e) => setNewHookTemplate(e.target.value)}
                    placeholder={t('explore:vaultHookBank.eGHowILightSmall')}
                    required
                    data-testid="custom-hook-template-input"
                    className="mt-1.5 w-full rounded-xl border border-white/[0.10] bg-[#0B0C0E] p-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-[#38bdf8]/50 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300">{t('explore:vaultHookBank.category')}</label>
                    <ObsidianSelect
                      size="sm"
                      ariaLabel={t('explore:ariaLabels.hookCategory')}
                      className="mt-1.5"
                      value={newHookCategory}
                      onChange={(val) => setNewHookCategory(val as VaultHookCategory)}
                      options={VAULT_HOOK_CATEGORIES.map((cat) => ({
                        value: cat,
                        label: cat,
                      }))}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-300">{t('explore:vaultHookBank.psychologyTriggerTag')}{' '}</label>
                    <input
                      type="text"
                      value={newHookPsychologyTag}
                      onChange={(e) => setNewHookPsychologyTag(e.target.value)}
                      placeholder={t('explore:vaultHookBank.eGVisualContrast')}
                      className="mt-1.5 w-full rounded-xl border border-white/[0.10] bg-[#0B0C0E] px-3 py-2 text-xs text-zinc-100 focus:border-[#38bdf8]/50 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300">{t('explore:vaultHookBank.compatibleProductionFormats')}{' '}</label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {ADAPT_FORMAT_OPTIONS.map((fmt) => {
                      const checked = newHookFormats.includes(fmt.id);
                      return (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() =>
                            setNewHookFormats((prev) =>
                              prev.includes(fmt.id)
                                ? prev.filter((f) => f !== fmt.id)
                                : [...prev, fmt.id],
                            )
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                            checked
                              ? 'border-[#38bdf8]/45 bg-[#38bdf8]/15 text-zinc-100'
                              : 'border-white/[0.08] bg-[#0B0C0E] text-zinc-500'
                          }`}
                        >
                          {t(`explore:vaultHooks.adaptFormats.${fmt.id}.label`)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] pt-4">
                  <button
                    type="button"
                    onClick={closeAddModal}
                    className="rounded-xl border border-white/[0.08] px-4 py-2 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
                  >{t('explore:vaultHookBank.cancel')}{' '}</button>
                  <button
                    type="submit"
                    data-testid="save-custom-hook-submit-btn"
                    className="rounded-xl bg-[#38bdf8] px-4 py-2 text-xs font-semibold text-[#0B0C0E] hover:bg-[#7dd3fc]"
                  >{t('explore:vaultHookBank.saveToHookBank')}{' '}</button>
                </div>
              </form>
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* =====================================================================
          PORTALED MODAL 2: 1-Click "Adapt to My Subject & Voice DNA" Engine
          ===================================================================== */}
      {isAdaptModalOpen && (
        <OverlayPortal tier="MODAL_DIALOG" overlayId="vault-adapt-hook-modal" onForceClose={closeAdaptModal} lockScroll>
          <div
            className={`fixed inset-0 ${LAYER_CLASS.MODAL_BACKDROP} flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm`}
            onClick={closeAdaptModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('explore:vaultHookBank.adaptStructuralHooksIntoReadyTo')}
              className={`relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.10] bg-[#121417] text-zinc-100 shadow-2xl ${LAYER_CLASS.MODAL_DIALOG}`}
              onClick={(e) => e.stopPropagation()}
              data-testid="vault-adapt-hook-modal"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#38bdf8]">
                      {getHookAdaptUiCopy(useVoiceDna, adaptedResults.length > 0).modalBadge}
                    </span>
                    <span
                      data-testid="vault-adapt-voice-dna-pill"
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap ${
                        useVoiceDna
                          ? 'border-[#38bdf8]/40 bg-[#38bdf8]/15 text-[#7dd3fc]'
                          : 'border-white/[0.10] bg-white/[0.04] text-zinc-400'
                      }`}
                    >
                      {useVoiceDna
                        ? t('explore:vaultHookBank.voiceDnaOn')
                        : t('explore:vaultHookBank.neutralMode')}
                    </span>
                    <span className="rounded border border-white/[0.08] bg-[#0B0C0E] px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                      {t('explore:vaultHookBank.templatesCount', { count: adaptTargetHooks.length })}
                    </span>
                  </div>
                  <h3 className="mt-0.5 text-base font-semibold text-zinc-100">{t('explore:vaultHookBank.adaptStructuralHooksIntoReadyTo')}{' '}</h3>
                </div>
                <button
                  type="button"
                  aria-label={t('explore:vaultHookBank.closeHookAdaptModal')}
                  onClick={closeAdaptModal}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 space-y-5 overflow-y-auto p-6">
                {/* Selected Source Templates Preview */}
                <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0B0C0E] p-3.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">{t('explore:vaultHookBank.selectedStructuralArchetypes')}{' '}</div>
                  {adaptTargetHooks.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-start justify-between gap-3 border-t border-white/[0.05] pt-2 first:border-t-0 first:pt-0"
                    >
                      <p className="text-xs text-zinc-200">{h.template}</p>
                      <span className="shrink-0 rounded border border-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-[#38bdf8]">
                        {h.psychologyTag}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Configuration Controls */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Subject Input + Quick-Pick Chips */}
                  <div className="lg:col-span-7">
                    <label className="block text-xs font-medium text-zinc-300">{t('explore:vaultHookBank.n1TargetSubjectVideoConcept')}{' '}</label>
                    <input
                      type="text"
                      value={adaptSubject}
                      onChange={(e) => setAdaptSubject(e.target.value)}
                      placeholder={t('explore:vaultHookBank.eGYourCoreTopicProduct')}
                      data-testid="vault-adapt-subject-input"
                      className="mt-1.5 w-full rounded-xl border border-white/[0.10] bg-[#0B0C0E] px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-[#38bdf8]/50 focus:outline-none"
                    />
                    {quickPickSubjects.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] text-zinc-500">{t('explore:vaultHookBank.quickPick')}</span>
                        {quickPickSubjects.slice(0, 5).map((chip) => (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => {
                              setAdaptSubject(chip.subject);
                              if (chip.productionFormat) {
                                setAdaptFormat(chip.productionFormat);
                              }
                            }}
                            className="rounded-md border border-white/[0.08] bg-[#0B0C0E] px-2 py-1 text-[10px] text-zinc-300 transition hover:border-[#38bdf8]/40 hover:text-white"
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Voice DNA Toggle */}
                  <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0B0C0E] p-3.5 lg:col-span-5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-medium text-zinc-200">{t('explore:vaultHookBank.applyCreatorVoiceDna')}{' '}</div>
                        <p className="mt-0.5 text-[11px] text-zinc-500">{t('explore:vaultHookBank.groundsWordingInYourSavedTone')}{' '}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={useVoiceDna}
                        onClick={() => setUseVoiceDna((v) => !v)}
                        data-testid="vault-adapt-voicedna-toggle"
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition ${
                          useVoiceDna
                            ? 'border-[#38bdf8] bg-[#38bdf8]'
                            : 'border-white/15 bg-zinc-800'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-[#0B0C0E] transition ${
                            useVoiceDna ? 'translate-x-5' : 'translate-x-1'
                          } mt-0.5`}
                        />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Production Format Selector */}
                <div>
                  <label className="block text-xs font-medium text-zinc-300">{t('explore:vaultHookBank.n2TargetProductionFormat100Format')}{' '}</label>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {ADAPT_FORMAT_OPTIONS.map((fmt) => {
                      const active = adaptFormat === fmt.id;
                      return (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => setAdaptFormat(fmt.id)}
                          data-testid={`vault-adapt-format-${fmt.id}`}
                          className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                            active
                              ? 'border-[#38bdf8]/50 bg-[#38bdf8]/12 text-zinc-100'
                              : 'border-white/[0.08] bg-[#0B0C0E] text-zinc-400 hover:border-white/[0.15]'
                          }`}
                        >
                          <span className="text-xs font-semibold text-zinc-100">{t(`explore:vaultHooks.adaptFormats.${fmt.id}.label`)}</span>
                          <span className="mt-1 text-[10px] leading-snug text-zinc-400">
                            {t(`explore:vaultHooks.adaptFormats.${fmt.id}.subtitle`)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Generate / Re-Adapt Action Button */}
                {(() => {
                  const adaptCopy = getHookAdaptUiCopy(useVoiceDna, adaptedResults.length > 0);
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
                      <span
                        data-testid="vault-adapt-helper-subtitle"
                        className="font-mono text-[11px] text-zinc-400"
                      >
                        {adaptCopy.helperSubtitle}
                      </span>
                      <button
                        type="button"
                        onClick={handleRunAdaptation}
                        disabled={isAdapting}
                        data-testid="vault-run-adaptation-btn"
                        className="inline-flex items-center gap-2 rounded-xl bg-[#38bdf8] px-5 py-2.5 text-xs font-semibold text-[#0B0C0E] transition hover:bg-[#7dd3fc] disabled:opacity-60 cursor-pointer shrink-0"
                      >
                        {isAdapting ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            {adaptCopy.loadingLabel}
                          </>
                        ) : (
                          <>
                            {useVoiceDna && <Sparkles className="h-3.5 w-3.5" />}
                            {adaptCopy.ctaLabel}
                          </>
                        )}
                      </button>
                    </div>
                  );
                })()}

                {adaptError && (
                  <div className="rounded-xl border border-white/[0.12] bg-[#0B0C0E] p-3 text-xs text-zinc-300">
                    {adaptError}
                  </div>
                )}

                {/* Adapted Variations Output */}
                {adaptedResults.length > 0 && (
                  <div className="space-y-6 pt-2" data-testid="vault-adapted-results-list">
                    {adaptedResults.map((item) => (
                      <div
                        key={item.sourceHookId}
                        className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0B0C0E] p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
                          <div className="text-xs font-medium text-zinc-300">
                            <span className="mr-2 font-mono text-[10px] text-[#38bdf8]">
                              [{item.psychologyTag}]
                            </span>
                            {item.sourceTemplate}
                          </div>
                          <span className="font-mono text-[10px] text-zinc-500">
                            {PRODUCTION_FORMAT_META[adaptFormat]?.label}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                          {item.variations.map((v, vIdx) => {
                            const copyKey = `${item.sourceHookId}-${vIdx}`;
                            const isCopied = copiedId === copyKey;
                            return (
                              <div
                                key={copyKey}
                                data-testid={`adapted-variation-card-${vIdx}`}
                                className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#121417] p-3.5"
                              >
                                <div>
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="rounded border border-[#38bdf8]/30 bg-[#38bdf8]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#38bdf8]">
                                      {v.style}
                                    </span>
                                    <span className="font-mono text-[10px] text-zinc-500">
                                      0{vIdx + 1}
                                    </span>
                                  </div>

                                  <p className="mt-2.5 text-xs font-medium leading-relaxed text-zinc-100">
                                    {v.hookText}
                                  </p>

                                  <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-2.5 text-[11px] text-zinc-400">
                                    <div>
                                      <span className="font-mono text-[10px] text-zinc-500">{t('explore:vaultHookBank.onScreen')}{' '}
                                      </span>
                                      <span className="text-zinc-200">{v.onScreenText}</span>
                                    </div>
                                    <div>
                                      <span className="font-mono text-[10px] text-zinc-500">{t('explore:vaultHookBank.visual')}{' '}
                                      </span>
                                      <span>{v.visualDirection}</span>
                                    </div>
                                    <div>
                                      <span className="font-mono text-[10px] text-zinc-500">{t('explore:vaultHookBank.audioFoley')}{' '}
                                      </span>
                                      <span>{v.audioCue}</span>
                                    </div>
                                  </div>
                                </div>

                                {/* 4 Required 1-Click Actions */}
                                <div className="mt-4 grid grid-cols-2 gap-1.5 border-t border-white/[0.06] pt-3">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyText(copyKey, v.hookText)}
                                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-[#0B0C0E] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:border-white/[0.18]"
                                  >
                                    {isCopied ? (
                                      <Check className="h-3 w-3 text-[#38bdf8]" />
                                    ) : (
                                      <Copy className="h-3 w-3 text-zinc-400" />
                                    )}
                                    {isCopied ? t('explore:referenceVault.copied') : t('explore:auto.copy')}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSendToBoard({
                                        title: `Hook · ${v.style} (${item.psychologyTag})`,
                                        content: [
                                          `HOOK (${v.style}): ${v.hookText}`,
                                          `ON-SCREEN TEXT: ${v.onScreenText}`,
                                          `VISUAL OPENING: ${v.visualDirection}`,
                                          `AUDIO / FOLEY: ${v.audioCue}`,
                                          `FORMAT: ${PRODUCTION_FORMAT_META[adaptFormat]?.label}`,
                                        ].join('\n'),
                                        categoryTag: 'HOOK-BANK',
                                        productionFormat: adaptFormat,
                                      })
                                    }
                                    data-testid={`adapted-send-to-board-${vIdx}`}
                                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-[#0B0C0E] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:border-white/[0.18]"
                                  >
                                    <Send className="h-3 w-3 text-[#38bdf8]" />{t('explore:vaultHookBank.sendToBoard')}{' '}</button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIsAdaptModalOpen(false);
                                      onOpenInProductionStudio({
                                        subject:
                                          adaptSubject.trim() ||
                                          nicheSummary.trim() ||
                                          'Adapted Hook Concept',
                                        variation: v,
                                        sourceTemplate: item.sourceTemplate,
                                        category: item.category,
                                        productionFormat: adaptFormat,
                                      });
                                    }}
                                    data-testid={`adapted-open-in-studio-${vIdx}`}
                                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#38bdf8]/30 bg-[#38bdf8]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#F3F4F6] transition hover:border-[#38bdf8]"
                                  >
                                    <Film className="h-3 w-3 text-[#38bdf8]" />{t('explore:vaultHookBank.productionStudio')}{' '}</button>

                                  <button
                                    type="button"
                                    onClick={() => handleSaveVariationToVault(item, v)}
                                    data-testid={`adapted-save-to-vault-${vIdx}`}
                                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-[#0B0C0E] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:border-white/[0.18]"
                                  >
                                    <Layers className="h-3 w-3 text-zinc-400" />{t('explore:vaultHookBank.saveToVault')}{' '}</button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}
    </div>
  );
};
