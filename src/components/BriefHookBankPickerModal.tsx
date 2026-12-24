import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  Bookmark,
  Check,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { OverlayPortal } from './OverlayPortal';
import { aiFetch, getActiveAuthToken } from '../utils/aiClientUtils';
import {
  VAULT_HOOK_BANK,
  VAULT_HOOK_CATEGORIES,
  loadCustomVaultHooks,
  loadSavedVaultHookIds,
  type VaultHookCategory,
  type VaultHookItem,
} from '../data/vaultHookBank';
import type {
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  HookSelectionMode,
  RankHookBankResponse,
  ScriptBriefMode,
  SelectedHookBankItem,
} from '../types/scriptBrief';
import {
  HOOK_BANK_CLIENT_TIMEOUT_MS,
  buildCompactHookBankCandidates,
  buildHookBankContextSignature,
  buildHookBankReferenceSummary,
  rankHooksLocallyFallback,
  resolveValidRankedHooks,
  type BriefHookRankContextInput,
  type ResolvedRecommendedHook,
} from '../utils/hookBankRankUtils';

export interface BriefHookBankPickerModalProps {
  isOpen: boolean;
  userId?: string;
  profileId?: string;
  mode?: ScriptBriefMode;
  selectedHookId?: string | null;
  hookSelectionMode?: HookSelectionMode;
  briefContext?: BriefHookRankContextInput | null;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  creatorDna?: Record<string, unknown> | null;
  onClose: () => void;
  onSelectHook: (hook: SelectedHookBankItem) => void;
  onUseReferenceHook?: () => void;
}

export const BriefHookBankPickerModal: React.FC<BriefHookBankPickerModalProps> = ({
  isOpen,
  userId = 'local-user',
  profileId = 'default',
  mode = 'adapt_reference',
  selectedHookId = null,
  hookSelectionMode = 'reference_default',
  briefContext = null,
  referenceReel = null,
  referenceBlueprint = null,
  creatorDna = null,
  onClose,
  onSelectHook,
  onUseReferenceHook,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<VaultHookCategory | 'ALL'>('ALL');
  const [activeTab, setActiveTab] = useState<'saved' | 'all'>('all');

  const [recommendedHooks, setRecommendedHooks] = useState<ResolvedRecommendedHook[]>([]);
  const [isRanking, setIsRanking] = useState(false);
  const [rankingNotice, setRankingNotice] = useState<string | null>(null);
  const [usedFallback, setUsedFallback] = useState(false);
  const [hasRankedOnce, setHasRankedOnce] = useState(false);

  const rankAbortRef = useRef<AbortController | null>(null);
  const lastRankedSignatureRef = useRef<string>('');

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

  const referenceSummary = useMemo(
    () => buildHookBankReferenceSummary(referenceReel, referenceBlueprint),
    [referenceReel, referenceBlueprint]
  );

  const primaryNiche = useMemo(() => {
    const raw = creatorDna?.primaryNiche ?? creatorDna?.niche;
    return typeof raw === 'string' ? raw.trim() : '';
  }, [creatorDna]);

  const hasSubjectContext = Boolean(
    String(briefContext?.subject || '').trim() ||
      String(briefContext?.videoGoal || '').trim() ||
      String(briefContext?.personalProof || '').trim() ||
      String(briefContext?.currentHookDraft || '').trim()
  );

  const contextSignature = useMemo(
    () =>
      buildHookBankContextSignature({
        briefContext,
        referenceSummary,
        primaryNiche,
        hookCount: allHooks.length,
      }),
    [briefContext, referenceSummary, primaryNiche, allHooks.length]
  );

  const latestRankDepsRef = useRef({
    allHooks,
    savedIds,
    briefContext,
    referenceSummary,
    creatorDna,
    primaryNiche,
    profileId,
    mode,
    contextSignature,
  });
  latestRankDepsRef.current = {
    allHooks,
    savedIds,
    briefContext,
    referenceSummary,
    creatorDna,
    primaryNiche,
    profileId,
    mode,
    contextSignature,
  };

  const runHookBankRanking = useCallback(async () => {
    const {
      allHooks: currentHooks,
      savedIds: currentSavedIds,
      briefContext: currentBriefCtx,
      referenceSummary: currentRefSummary,
      creatorDna: currentDna,
      primaryNiche: currentNiche,
      profileId: currentProfileId,
      mode: currentMode,
      contextSignature: currentSig,
    } = latestRankDepsRef.current;

    if (currentHooks.length === 0) {
      setRecommendedHooks([]);
      return;
    }

    if (rankAbortRef.current) {
      rankAbortRef.current.abort();
    }
    const controller = new AbortController();
    rankAbortRef.current = controller;
    let didTimeout = false;
    const timeoutId = window.setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, HOOK_BANK_CLIENT_TIMEOUT_MS);

    setIsRanking(true);
    setRankingNotice(null);

    try {
      const token = await getActiveAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const compactHooks = buildCompactHookBankCandidates(currentHooks, currentSavedIds);

      const res = await aiFetch('/api/scripts/rank-hook-bank', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          profileId: currentProfileId || 'default',
          mode: currentMode,
          subject: currentBriefCtx?.subject || '',
          videoGoal: currentBriefCtx?.videoGoal || '',
          personalProof: currentBriefCtx?.personalProof || '',
          currentHookDraft: currentBriefCtx?.currentHookDraft || '',
          shootStyle: currentBriefCtx?.shootStyle || '',
          referenceSummary: currentRefSummary,
          ...(currentDna && Object.keys(currentDna).length > 0 ? { creatorDna: currentDna } : {}),
          hooks: compactHooks,
          maxResults: 8,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as Partial<RankHookBankResponse> & {
        error?: string;
      };

      if (controller.signal.aborted && !didTimeout) return;

      if (!res.ok || !Array.isArray(payload.matches)) {
        throw new Error(payload.error || `Hook ranking returned HTTP ${res.status}.`);
      }

      const validResolved = resolveValidRankedHooks(payload.matches, currentHooks);
      if (validResolved.length > 0) {
        setRecommendedHooks(validResolved);
        setUsedFallback(Boolean(payload.usedFallback));
        setRankingNotice(payload.notice || null);
      } else {
        const localFallback = rankHooksLocallyFallback({
          allHooks: currentHooks,
          savedIds: currentSavedIds,
          briefContext: currentBriefCtx,
          referenceSummary: currentRefSummary,
          primaryNiche: currentNiche,
          maxResults: 6,
        });
        setRecommendedHooks(localFallback);
        setUsedFallback(true);
        setRankingNotice('Matched locally by topic & psychology — tap Re-rank to try AI again.');
      }
      lastRankedSignatureRef.current = currentSig;
      setHasRankedOnce(true);
    } catch (err) {
      if (controller.signal.aborted && !didTimeout) return;
      const localFallback = rankHooksLocallyFallback({
        allHooks: currentHooks,
        savedIds: currentSavedIds,
        briefContext: currentBriefCtx,
        referenceSummary: currentRefSummary,
        primaryNiche: currentNiche,
        maxResults: 6,
      });
      setRecommendedHooks(localFallback);
      setUsedFallback(true);
      setHasRankedOnce(true);
      lastRankedSignatureRef.current = currentSig;
      const shortErr = didTimeout
        ? 'AI ranking timed out — showing instant topic & psychology matches.'
        : err instanceof Error && err.message.trim()
          ? `Showing instant local matches (${err.message.trim().slice(0, 100)}).`
          : 'Showing instant topic & psychology matches.';
      setRankingNotice(shortErr);
    } finally {
      window.clearTimeout(timeoutId);
      if (rankAbortRef.current === controller) {
        rankAbortRef.current = null;
      }
      setIsRanking(false);
    }
  }, []);

  // Automatically rank hooks whenever the modal opens (or context changed since last open)
  useEffect(() => {
    if (!isOpen) {
      rankAbortRef.current?.abort();
      setIsRanking(false);
      return;
    }

    if (lastRankedSignatureRef.current !== contextSignature || !hasRankedOnce) {
      void runHookBankRanking();
    }

    return () => {
      rankAbortRef.current?.abort();
    };
  }, [isOpen, contextSignature, hasRankedOnce, runHookBankRanking]);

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

  const handleApplyHook = (hook: VaultHookItem) => {
    onSelectHook({
      id: hook.id,
      title: hook.psychologyTag,
      text: hook.template,
      category: hook.category,
      psychologyTag: hook.psychologyTag,
    });
    onClose();
  };

  if (!isOpen) return null;

  const isContextStale =
    hasRankedOnce && !isRanking && lastRankedSignatureRef.current !== contextSignature;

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
          className="w-full max-w-3xl max-h-[86vh] flex flex-col bg-[#0B1014] border border-[#243742] rounded-xl shadow-2xl overflow-hidden text-[#F1F5F6]"
        >
          {/* Header */}
          <header className="px-4 py-3.5 border-b border-[#18242C] bg-[#090D11] flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('studio:hookBankPicker.smartHookBank')}</span>
                <span className="text-[#5B707B]">·</span>
                <span className="text-[#8CA0AB]">{allHooks.length}{' '}{t('studio:hookBankPicker.hooks')}</span>
              </div>
              <h3
                id="brief-hook-bank-title"
                className="text-sm sm:text-base font-bold text-[#F1F5F6]"
              >
                {t('studio:hookBankPicker.pickAHookWithoutLeavingYour')}
              </h3>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {mode === 'adapt_reference' && onUseReferenceHook && (
                <button
                  type="button"
                  data-testid="brief-hook-bank-use-reference-btn"
                  onClick={() => {
                    onUseReferenceHook();
                    onClose();
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    hookSelectionMode === 'reference_default'
                      ? 'bg-[#10242A] border-[#2BB3C0]/55 text-[#8CE9F2]'
                      : 'bg-[#0F171D] border-[#243540] text-[#C6D4DB] hover:border-[#38bdf8]/60 hover:text-[#7dd3fc]'
                  }`}
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>{t('studio:hookBankPicker.useReferenceVideoHook')}</span>
                </button>
              )}

              <button
                type="button"
                aria-label={t('studio:hookBankPicker.closeHookBankPicker')}
                data-testid="brief-hook-bank-close-btn"
                onClick={onClose}
                className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-[#1E2C35] bg-[#0F171D] text-[#8CA0AB] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/60 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Scrollable Body: Recommended Top Section + Full Searchable Hook Bank Below */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            {/* Top Section: Recommended for Your Topic & DNA */}
            <section
              aria-label={t('studio:hookBankPicker.recommendedHooksForYourTopicAnd')}
              data-testid="brief-hook-bank-recommended-section"
              className="p-4 border-b border-[#18242C] bg-[#0D1419] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-4 h-4 text-[#8b5cf6] shrink-0" aria-hidden="true" />
                  <h4 className="text-xs sm:text-[13px] font-bold text-[#F1F5F6]">
                    {t('studio:hookBankPicker.recommendedForYourTopicDna')}
                  </h4>
                  {!isRanking && recommendedHooks.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#18252E] border border-[#263945] text-[10px] font-mono text-[#9FC0CE]">
                      {t('studio:hookBankPicker.top')}{' '}{recommendedHooks.length}{' '}{t('studio:hookBankPicker.of')}{' '}{allHooks.length}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  data-testid="brief-hook-bank-rerank-btn"
                  disabled={isRanking}
                  onClick={() => void runHookBankRanking()}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                    isContextStale
                      ? 'bg-[#261B0D] border-[#38bdf8]/70 text-[#7dd3fc]'
                      : 'bg-[#0A1116] border-[#22323C] text-[#7DE3ED] hover:border-[#2BB3C0]/60 hover:text-[#E6FAFC]'
                  }`}
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isRanking ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>
                    {isRanking ? t('studio:auto.rankingHooks') : t('studio:auto.reRankForCurrentAnswers')}
                  </span>
                </button>
              </div>

              {/* Prompt when Q1-Q3 are empty */}
              {!hasSubjectContext && (
                <div
                  data-testid="brief-hook-bank-empty-context-tip"
                  className="rounded-md border border-[#2BB3C0]/30 bg-[#0A1A20] px-3 py-2 flex items-start gap-2 text-[11px] text-[#9EDCE3]"
                >
                  <Info className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {t('studio:hookBankPicker.rankedFromYourReferenceVideoCreator')}
                  </span>
                </div>
              )}

              {/* Graceful fallback notice if AI fell back to local matcher */}
              {rankingNotice && (
                <p
                  data-testid="brief-hook-bank-ranking-notice"
                  className="text-[11px] text-[#7dd3fc]"
                >
                  {rankingNotice}
                </p>
              )}

              {/* Loading Skeleton vs Ranked Recommendations */}
              {isRanking ? (
                <div
                  data-testid="brief-hook-bank-ranking-loading"
                  className="space-y-2"
                  aria-busy="true"
                >
                  <div className="flex items-center gap-2 text-[11px] text-[#7DE3ED]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" aria-hidden="true" />
                    <span>
                      {t('studio:hookBankPicker.scanningAll')}{' '}{allHooks.length}{' '}{t('studio:hookBankPicker.hooksAgainstYourQ1Q3Answers')}
                    </span>
                  </div>
                  {[1, 2, 3].map((row) => (
                    <div
                      key={row}
                      className="rounded-lg border border-[#1B2A34] bg-[#0B1116] p-3 space-y-2 animate-pulse"
                    >
                      <div className="h-3.5 w-4/5 rounded bg-[#182630]" />
                      <div className="h-2.5 w-3/5 rounded bg-[#142029]" />
                    </div>
                  ))}
                </div>
              ) : recommendedHooks.length > 0 ? (
                <div className="grid grid-cols-1 gap-2">
                  {recommendedHooks.map(({ hook, reason }, idx) => {
                    const isSelected = selectedHookId === hook.id;
                    const isBookmarked = hook.isCustom || savedIds.has(hook.id);
                    return (
                      <div
                        key={`rec-${hook.id}`}
                        data-testid={`brief-hook-bank-recommended-${hook.id}`}
                        className={`rounded-lg border p-3 transition-colors space-y-1.5 ${
                          isSelected
                            ? 'bg-[#112A32] border-[#2BB3C0]'
                            : 'bg-[#0A1014] border-[#1F313D] hover:border-[#2BB3C0]/55'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-[#38bdf8]/15 border border-[#38bdf8]/40 font-mono text-[10px] font-bold text-[#7dd3fc]">
                                #{idx + 1}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[#142028] border border-[#22323C] text-[10px] text-[#B8C7CF]">
                                {hook.psychologyTag}
                              </span>
                              <span className="text-[10px] text-[#7D939E]">
                                {hook.category.split('&')[0].trim()}
                              </span>
                              {isBookmarked && (
                                <span className="text-[10px] text-[#38bdf8] font-medium">
                                  · {hook.isCustom ? t('studio:auto.custom') : t('studio:auto.saved')}
                                </span>
                              )}
                            </div>

                            <p className="text-xs sm:text-[13px] font-semibold leading-snug text-[#F1F5F6]">
                              {hook.template}
                            </p>

                            <p
                              data-testid={`brief-hook-bank-reason-${hook.id}`}
                              className="text-[11px] text-[#9AC4CF] leading-snug"
                            >
                              {reason}
                            </p>
                          </div>

                          <button
                            type="button"
                            data-testid={`brief-hook-bank-use-recommended-${hook.id}`}
                            onClick={() => handleApplyHook(hook)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                              isSelected
                                ? 'bg-[#2BB3C0]/20 border border-[#2BB3C0] text-[#8CE9F2]'
                                : 'bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#070B0E]'
                            }`}
                          >
                            {isSelected ? (
                              <>
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('studio:hookBankPicker.selected')}</span>
                              </>
                            ) : (
                              <span>{t('studio:hookBankPicker.useThisHook')}</span>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </section>

            {/* All Hooks Search & Filter Bar */}
            <div className="px-4 py-3 border-b border-[#18242C] bg-[#0B1116] space-y-2.5 sticky top-0 z-10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]">
                  {t('studio:hookBankPicker.browseAllHookBankPatterns')}{filteredHooks.length})
                </span>
                {usedFallback && !isRanking && (
                  <span className="text-[10px] text-[#7D939E]">
                    {t('studio:hookBankPicker.all')}{' '}{allHooks.length}{' '}{t('studio:hookBankPicker.hooksAvailableBelow')}
                  </span>
                )}
              </div>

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
                    placeholder={t('studio:hookBankPicker.searchHookPatternsPsychologyOrKeywords')}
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
                    {t('studio:hookBankPicker.all2')}{allHooks.length})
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
                    {t('studio:hookBankPicker.savedCustom')}{savedAndCustomCount})
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setActiveCategory('ALL')}
                  className={`px-2.5 py-1 rounded-full text-[11px] border whitespace-nowrap transition-colors cursor-pointer ${
                    activeCategory === 'ALL'
                      ? 'bg-[#38bdf8]/15 border-[#38bdf8]/60 text-[#7dd3fc] font-semibold'
                      : 'bg-[#090E12] border-[#22323C] text-[#9FB1BA] hover:text-[#F1F5F6]'
                  }`}
                >
                  {t('studio:hookBankPicker.allCategories')}
                </button>
                {VAULT_HOOK_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`px-2.5 py-1 rounded-full text-[11px] border whitespace-nowrap transition-colors cursor-pointer ${
                      activeCategory === cat
                        ? 'bg-[#38bdf8]/15 border-[#38bdf8]/60 text-[#7dd3fc] font-semibold'
                        : 'bg-[#090E12] border-[#22323C] text-[#9FB1BA] hover:text-[#F1F5F6]'
                    }`}
                  >
                    {cat.split('&')[0].trim()}
                  </button>
                ))}
              </div>
            </div>

            {/* Full Accessible Hook List (~210+ hooks) */}
            <div className="p-4 space-y-2">
              {filteredHooks.length === 0 ? (
                <div className="py-10 text-center space-y-1.5">
                  <p className="text-xs font-medium text-[#A2B3BC]">
                    {activeTab === 'saved' && savedAndCustomCount === 0
                      ? t('studio:auto.noSavedOrCustomHooks')
                      : t('studio:auto.noHooksMatchYourCurrent')}
                  </p>
                  {activeTab === 'saved' && savedAndCustomCount === 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('all')}
                      className="text-xs text-[#2BB3C0] hover:underline cursor-pointer"
                    >
                      {t('studio:hookBankPicker.browseAll')}{' '}{allHooks.length}{' '}{t('studio:hookBankPicker.hooks2')}
                    </button>
                  )}
                </div>
              ) : (
                filteredHooks.map((hook) => {
                  const isSelected = selectedHookId === hook.id;
                  const isBookmarked = hook.isCustom || savedIds.has(hook.id);
                  return (
                    <button
                      key={hook.id}
                      type="button"
                      data-testid={`brief-hook-bank-item-${hook.id}`}
                      onClick={() => handleApplyHook(hook)}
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
                            {t('studio:hookBankPicker.selected')}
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
                            <span className="inline-flex items-center gap-1 text-[#38bdf8] font-medium">
                              <Sparkles className="w-2.5 h-2.5" />
                              {hook.isCustom ? t('studio:auto.custom') : t('studio:auto.saved')}
                            </span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Footer */}
          <footer className="px-4 py-2.5 border-t border-[#18242C] bg-[#090D11] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7D939E] shrink-0">
            <span>
              {customHooks.length > 0
                ? t('studio:plurals.customHooksLoaded', { count: customHooks.length })
                : t('studio:auto.selectAnyHookToApply')}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded border border-[#22323C] bg-[#10181E] text-[#C6D4DB] hover:text-[#F1F5F6] cursor-pointer"
            >
              {t('studio:hookBankPicker.done')}
            </button>
          </footer>
        </div>
      </div>
    </OverlayPortal>
  );
};
