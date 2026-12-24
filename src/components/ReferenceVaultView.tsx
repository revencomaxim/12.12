import React, { useMemo, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  Copy,
  Check,
  Search,
  ArrowUpRight,
  Loader2,
  Flame,
  Sparkles,
  Plus,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { ScriptBlueprint, StyleDNA } from '../types/script';
import { countSpokenWords, estimateDurationSeconds, scriptToMarkdown } from '../utils/scriptUtils';
import { compareBangersByFollowerGrowth, getFollowersGained, isBangerScript } from '../utils/vaultUtils';
import { formatCompactMetric } from '../utils/workflowUtils';
import { isBuiltInStyleId } from '../utils/styleDnaUtils';
import { buildGearAwareFramingSummary } from '../utils/onboardingUtils';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface ReferenceVaultViewProps {
  activeProfileId?: string;
  referenceScripts: ScriptBlueprint[];
  savedScripts?: ScriptBlueprint[];
  styleProfiles: StyleDNA[];
  activeStyleId: string;
  onSelectStyle: (id: string) => void;
  onAddStyleProfile: (profile: StyleDNA) => void;
  onUpdateStyleProfile?: (profile: StyleDNA) => void;
  onDeleteStyleProfile?: (styleId: string) => void;
  onCloneToStudio: (script: ScriptBlueprint) => void;
  onBrainstormFromReference: (script: ScriptBlueprint) => void;
  onBuildInStudio?: (script: ScriptBlueprint) => void;
  ultraEcoMode?: boolean;
  examplePackLoaded?: boolean;
  onLoadExamplePack?: () => void;
  gearFormat?: CreatorPersonalization['gearFormat'];
  externalCategoryFilter?: string;
  onCategoryFilterChange?: (nextCategory: string) => void;
}

export const ReferenceVaultView: React.FC<ReferenceVaultViewProps> = ({
  activeProfileId,
  referenceScripts,
  savedScripts = [],
  styleProfiles,
  activeStyleId,
  onSelectStyle,
  onAddStyleProfile,
  onUpdateStyleProfile,
  onDeleteStyleProfile,
  onCloneToStudio,
  onBrainstormFromReference,
  onBuildInStudio,
  ultraEcoMode = true,
  examplePackLoaded = false,
  onLoadExamplePack,
  gearFormat,
  externalCategoryFilter,
  onCategoryFilterChange,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [selectedId, setSelectedId] = useState<string>(referenceScripts[0]?.id ?? '');
  const [inspectedStyleId, setInspectedStyleId] = useState<string>(activeStyleId);
  const [categoryFilter, setCategoryFilterState] = useState<string>(externalCategoryFilter || 'All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedCaption, setCopiedCaption] = useState(false);

  const setCategoryFilter = React.useCallback(
    (next: string) => {
      setCategoryFilterState(next);
      onCategoryFilterChange?.(next);
    },
    [onCategoryFilterChange]
  );

  React.useEffect(() => {
    if (externalCategoryFilter !== undefined && externalCategoryFilter !== categoryFilter) {
      setCategoryFilterState(externalCategoryFilter);
    }
  }, [externalCategoryFilter]);

  React.useEffect(() => {
    setSelectedId(referenceScripts[0]?.id ?? '');
    setInspectedStyleId(activeStyleId);
    setCategoryFilterState(externalCategoryFilter || 'All');
    setSearchQuery('');
  }, [activeProfileId]);

  React.useEffect(() => {
    setInspectedStyleId((prev) =>
      styleProfiles.some((p) => p.id === prev) ? prev : activeStyleId
    );
  }, [styleProfiles, activeStyleId]);

  // Paste or pick a saved script to extract a reusable Script Style Blueprint
  const [showAnalyzer, setShowAnalyzer] = useState(false);
  const [customStyleName, setCustomStyleName] = useState('');
  const [customSourceLabel, setCustomSourceLabel] = useState('');
  const [selectedSeedScriptId, setSelectedSeedScriptId] = useState('');
  const [customRawText, setCustomRawText] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  // Inline rename state for user-created custom script styles
  const [renamingStyleId, setRenamingStyleId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const activeStyle = useMemo(
    () => styleProfiles.find((p) => p.id === activeStyleId) ?? styleProfiles[0],
    [styleProfiles, activeStyleId]
  );

  const inspectedStyle = useMemo(
    () => styleProfiles.find((p) => p.id === inspectedStyleId) ?? activeStyle,
    [styleProfiles, inspectedStyleId, activeStyle]
  );

  const isInspectingActive = inspectedStyle?.id === activeStyle?.id;
  const resolvedLocationFraming = useMemo(() => {
    if (!inspectedStyle) return '';
    const rawFraming = (inspectedStyle.defaultFraming || '').trim();
    const rawVisual = (inspectedStyle.visualSignature || '').trim();
    if (!rawFraming || rawFraming.toLowerCase() === rawVisual.toLowerCase()) {
      return buildGearAwareFramingSummary(gearFormat);
    }
    return rawFraming;
  }, [inspectedStyle, gearFormat]);

  const nonArchivedSavedScripts = useMemo(
    () => savedScripts.filter((s) => !s.archived && Array.isArray(s.timeline) && s.timeline.length > 0),
    [savedScripts]
  );

  const bangerCount = useMemo(
    () => referenceScripts.filter((s) => isBangerScript(s)).length,
    [referenceScripts]
  );

  const categories = useMemo(() => {
    const unique = Array.from(new Set(referenceScripts.map((s) => s.category)));
    return bangerCount > 0 ? ['All', 'Banger Winners', ...unique] : ['All', ...unique];
  }, [referenceScripts, bangerCount]);

  const topFollowerBangerId = useMemo(() => {
    const bangers = referenceScripts
      .filter((s) => isBangerScript(s) && getFollowersGained(s) > 0)
      .sort(compareBangersByFollowerGrowth);
    return bangers[0]?.id ?? null;
  }, [referenceScripts]);

  const filteredScripts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = referenceScripts.filter((script) => {
      const matchesCat =
        categoryFilter === 'All'
          ? true
          : categoryFilter === 'Banger Winners'
            ? isBangerScript(script)
            : script.category === categoryFilter;
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        script.title.toLowerCase().includes(q) ||
        script.subtitle.toLowerCase().includes(q) ||
        script.goal.toLowerCase().includes(q) ||
        (script.performanceLog?.lesson || '').toLowerCase().includes(q) ||
        `day ${script.dayNumber}`.includes(q)
      );
    });
    const bangers = list.filter((s) => isBangerScript(s)).sort(compareBangersByFollowerGrowth);
    const others = list.filter((s) => !isBangerScript(s));
    return [...bangers, ...others];
  }, [referenceScripts, categoryFilter, searchQuery]);

  const selectedScript = useMemo(
    () =>
      filteredScripts.find((s) => s.id === selectedId) ??
      filteredScripts[0] ??
      referenceScripts[0],
    [filteredScripts, selectedId, referenceScripts]
  );

  const handleCopyCaption = async () => {
    if (!selectedScript) return;
    try {
      await navigator.clipboard.writeText(selectedScript.caption);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handlePickSavedScriptSeed = (scriptId: string) => {
    setSelectedSeedScriptId(scriptId);
    if (!scriptId) return;
    const found = nonArchivedSavedScripts.find((s) => s.id === scriptId);
    if (!found) return;
    setCustomRawText(scriptToMarkdown(found));
    if (!customStyleName.trim()) {
      setCustomStyleName(`${found.title.slice(0, 36).trim()} Style`);
    }
    if (!customSourceLabel.trim()) {
      setCustomSourceLabel(`Extracted from saved script · ${found.title}`);
    }
  };

  const handleAnalyzeCustomStyle = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnalyzeError(null);
    if (customRawText.trim().length < 80) {
      setAnalyzeError('Paste at least one short sample script (80+ characters) or pick a saved script above so we can analyze its structure.');
      return;
    }
    setIsAnalyzing(true);
    try {
      const effectiveLabel =
        customSourceLabel.trim() ||
        (customStyleName.trim() ? `Custom Blueprint · ${customStyleName.trim()}` : 'Custom Script Style Sample');
      const res = await aiFetch('/api/style/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: customRawText.trim(),
          sourceLabel: effectiveLabel,
          ecoMode: ultraEcoMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not analyze blueprint style.');
      }
      const nextProfile: StyleDNA = {
        ...data.styleDNA,
        name: customStyleName.trim() || data.styleDNA.name || 'Custom Script Style',
        sourceLabel: effectiveLabel,
      };
      onAddStyleProfile(nextProfile);
      onSelectStyle(nextProfile.id);
      setInspectedStyleId(nextProfile.id);
      setCustomStyleName('');
      setCustomRawText('');
      setCustomSourceLabel('');
      setSelectedSeedScriptId('');
      setShowAnalyzer(false);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Failed to analyze custom style.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCommitRename = (profile: StyleDNA) => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== profile.name && onUpdateStyleProfile) {
      onUpdateStyleProfile({ ...profile, name: trimmed });
    }
    setRenamingStyleId(null);
    setRenameDraft('');
  };

  const selectedWordCount = selectedScript ? countSpokenWords(selectedScript.timeline) : 0;
  const selectedEstSec = estimateDurationSeconds(selectedWordCount);

  return (
    <div
      data-tour="reference-vault-content"
      className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10"
    >
      {/* Section 1: Script Style Blueprints Manager */}
      <section aria-labelledby="style-dna-heading" className="border-b border-white/[0.08] pb-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-mono text-[#8a8f98]">{t('explore:referenceVault.scriptStyleBlueprints')}{' '}{inspectedStyle.sourceLabel}
              </p>
              {isInspectingActive ? (
                <span
                  data-testid="active-blueprint-badge"
                  className="inline-flex items-center gap-1 rounded-full bg-[#22c55e]/10 border border-[#22c55e]/30 px-2.5 py-0.5 text-[10px] font-mono font-semibold text-[#22c55e]"
                >{t('explore:referenceVault.activeBlueprint')}{' '}</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#191a1f] border border-white/[0.12] px-2.5 py-0.5 text-[10px] font-mono font-semibold text-[#d0d6e0]">{t('explore:referenceVault.previewingNotActive')}{' '}</span>
              )}
            </div>
            <h1
              id="style-dna-heading"
              className="mt-1 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f7f8f8] [text-wrap:balance]"
            >
              {inspectedStyle.id === 'mr-solo-system-days-20-30' &&
              inspectedStyle.name === 'Creator Core Short-Form Blueprint'
                ? t('explore:referenceVault.coreBlueprintName')
                : inspectedStyle.name}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!isInspectingActive && (
              <button
                type="button"
                data-testid="set-active-blueprint-btn"
                onClick={() => onSelectStyle(inspectedStyle.id)}
                className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-4 py-2 text-sm font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-xl md:rounded-full transition-colors cursor-pointer whitespace-nowrap"
              >
                <Check className="w-4 h-4" />{t('explore:referenceVault.setAsActiveBlueprint')}{' '}</button>
            )}
            {styleProfiles.length > 1 && (
              <div className="flex items-center gap-2 text-sm text-[#8a8f98]">
                <span>{t('explore:referenceVault.activeStyle')}</span>
                <div className="w-56 min-w-0">
                  <ObsidianSelect
                    data-testid="style-profile-select"
                    ariaLabel={t('explore:ariaLabels.activeScriptStyle')}
                    value={activeStyle.id}
                    onChange={(nextId) => {
                      onSelectStyle(nextId);
                      setInspectedStyleId(nextId);
                    }}
                    options={styleProfiles.map((p) => ({
                      value: p.id,
                      label: p.name,
                    }))}
                  />
                </div>
              </div>
            )}
            <button
              type="button"
              data-testid="add-script-style-btn"
              onClick={() => setShowAnalyzer((prev) => !prev)}
              className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-4 py-2 text-sm font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-xl md:rounded-full transition-colors cursor-pointer whitespace-nowrap"
            >
              {showAnalyzer ? (
                <>
                  <X className="w-4 h-4" />{t('explore:referenceVault.closeStyleBuilder')}{' '}</>
              ) : (
                <>
                  <Plus className="w-4 h-4" />{t('explore:referenceVault.analyzeNewScriptStyle')}{' '}</>
              )}
            </button>
          </div>
        </div>

        {/* Base & User Custom Script Style Profiles Switcher */}
        <div
          role="group"
          aria-label={t('explore:referenceVault.scriptStyleBlueprints2')}
          data-testid="style-profiles-strip"
          className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          {styleProfiles.map((profile) => {
            const isActive = profile.id === activeStyle.id;
            const isInspected = profile.id === inspectedStyle.id;
            const isBuiltIn = isBuiltInStyleId(profile.id);
            const isRenaming = renamingStyleId === profile.id;
            return (
              <div
                key={profile.id}
                data-testid={`style-profile-card-${profile.id}`}
                className={`group rounded-xl border px-4 py-3 transition-colors ${
                  isInspected
                    ? isActive
                      ? 'bg-[#191a1f] border-[#7c3aed]/60 text-[#f7f8f8]'
                      : 'bg-[#191a1f] border-white/[0.2] text-[#f7f8f8]'
                    : isActive
                      ? 'bg-[#111215] border-[#7c3aed]/40 text-[#d0d6e0]'
                      : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.16] hover:bg-[#191a1f]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  {isRenaming ? (
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <input
                        type="text"
                        aria-label={t('explore:referenceVault.renameScriptStyle')}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCommitRename(profile);
                          } else if (e.key === 'Escape') {
                            setRenamingStyleId(null);
                            setRenameDraft('');
                          }
                        }}
                        autoFocus
                        className="flex-1 min-w-0 px-2 py-1 text-xs text-[#F1F5F6] bg-[#090F13] border border-[#2BB3C0] rounded focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleCommitRename(profile)}
                        className="p-1 text-[#34D399] hover:text-[#6EE7B7] cursor-pointer"
                        title={t('explore:referenceVault.saveName')}
                        aria-label={t('explore:referenceVault.saveScriptStyleName')}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingStyleId(null);
                          setRenameDraft('');
                        }}
                        className="p-1 text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                        title={t('explore:referenceVault.cancelRename')}
                        aria-label={t('explore:referenceVault.cancelRename')}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-pressed={isInspected}
                      onClick={() => setInspectedStyleId(profile.id)}
                      className="flex-1 min-w-0 overflow-hidden text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-[#F1F5F6] leading-snug line-clamp-2">
                          {profile.name}
                        </span>
                        {isBuiltIn && (
                          <span className="shrink-0 rounded bg-white/[0.06] border border-white/[0.1] px-1.5 py-0.5 text-[10px] font-mono text-[#A2B3BC]">{t('explore:referenceVault.base')}{' '}</span>
                        )}
                      </div>
                    </button>
                  )}

                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        isActive
                          ? 'text-[#22c55e] font-semibold'
                          : isInspected
                            ? 'text-[#f7f8f8] font-semibold'
                            : 'text-[#8a8f98]'
                      }`}
                    >
                      {isActive ? t('explore:auto.active') : isInspected ? t('explore:auto.viewing') : `~${profile.targetDurationSeconds}s`}
                    </span>
                    {!isBuiltIn && !isRenaming && onUpdateStyleProfile && (
                      <button
                        type="button"
                        data-testid={`rename-style-btn-${profile.id}`}
                        onClick={() => {
                          setRenamingStyleId(profile.id);
                          setRenameDraft(profile.name);
                        }}
                        title={t('explore:referenceVault.renameCustomScriptStyle')}
                        aria-label={t('explore:auto.rename', { v1: profile.name })}
                        className="p-1 text-[#6D828D] hover:text-[#2BB3C0] rounded cursor-pointer transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!isBuiltIn && !isRenaming && onDeleteStyleProfile && (
                      <button
                        type="button"
                        data-testid={`delete-style-btn-${profile.id}`}
                        onClick={() => onDeleteStyleProfile(profile.id)}
                        title={t('explore:referenceVault.deleteCustomScriptStyle')}
                        aria-label={t('explore:auto.delete2', { v1: profile.name })}
                        className="p-1 text-[#6D828D] hover:text-[#F87171] rounded cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setInspectedStyleId(profile.id)}
                  className="w-full text-left cursor-pointer"
                >
                  <p className="mt-1 text-xs text-[#8CA0AB] line-clamp-1">{profile.sourceLabel}</p>
                  <p className="mt-1.5 text-[11px] font-mono tabular-nums text-[#7D939E]">
                    ~{profile.targetDurationSeconds}s · {profile.targetWordRange[0]}–{profile.targetWordRange[1]}{' '}{t('explore:referenceVault.words')}{' '}{profile.beatStructure.length}{' '}{t('explore:referenceVault.beats')}{' '}</p>
                </button>
              </div>
            );
          })}

          {/* Quick + Add Script Style Card */}
          <button
            type="button"
            data-testid="add-script-style-card"
            onClick={() => setShowAnalyzer(true)}
            className="text-left rounded-xl border border-dashed border-white/[0.12] hover:border-white/[0.24] bg-[#111215] hover:bg-[#191a1f] px-4 py-3 transition-colors cursor-pointer flex flex-col justify-center"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[#f7f8f8]">
              <Plus className="w-4 h-4 text-[#8a8f98]" />
              <span>{t('explore:referenceVault.addCustomScriptStyle')}</span>
            </div>
            <p className="mt-1 text-xs text-[#8a8f98]">{t('explore:referenceVault.pasteAnyScriptYouLoveOr')}{' '}</p>
          </button>
        </div>

        {/* Optional Paste-or-Pick-to-Analyze Drawer */}
        {showAnalyzer && (
          <form
            onSubmit={handleAnalyzeCustomStyle}
            data-testid="add-script-style-form"
            className="mt-6 bg-[#111215] border border-white/[0.09] rounded-xl p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-xl font-bold text-[#F1F5F6]">{t('explore:referenceVault.buildAReusableScriptStyleBlueprint')}{' '}</h2>
              <p className="text-xs text-[#8CA0AB] mt-0.5">{t('explore:referenceVault.nameYourStylePasteAnyScript')}{' '}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-1 space-y-3">
                <div>
                  <label
                    htmlFor="custom-style-name"
                    className="block text-xs font-medium text-[#A2B3BC] mb-1.5"
                  >{t('explore:referenceVault.styleName')}{' '}</label>
                  <input
                    id="custom-style-name"
                    type="text"
                    value={customStyleName}
                    onChange={(e) => setCustomStyleName(e.target.value)}
                    placeholder={t('explore:referenceVault.eGFast3StepTutorial')}
                    className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
                {nonArchivedSavedScripts.length > 0 && (
                  <div>
                    <label
                      htmlFor="custom-style-saved-script"
                      className="block text-xs font-medium text-[#A2B3BC] mb-1.5"
                    >{t('explore:referenceVault.orLoadOneOfYourSaved')}{' '}</label>
                    <ObsidianSelect
                      id="custom-style-saved-script"
                      ariaLabel={t('explore:ariaLabels.orLoadOneOfYourSaved')}
                      value={selectedSeedScriptId}
                      onChange={handlePickSavedScriptSeed}
                      placeholder={t('explore:referenceVault.chooseASavedScript')}
                      options={[
                        { value: '', label: 'Choose a saved script...' },
                        ...nonArchivedSavedScripts.slice(0, 30).map((s) => ({
                          value: s.id,
                          label: s.title || 'Untitled Script',
                        })),
                      ]}
                    />
                  </div>
                )}
                <div>
                  <label
                    htmlFor="custom-style-label"
                    className="block text-xs font-medium text-[#A2B3BC] mb-1.5"
                  >{t('explore:referenceVault.notesSourceLabelOptional')}{' '}</label>
                  <input
                    id="custom-style-label"
                    type="text"
                    value={customSourceLabel}
                    onChange={(e) => setCustomSourceLabel(e.target.value)}
                    placeholder={t('explore:referenceVault.eGPunchyTalkingHeadBreakdown')}
                    className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <label
                  htmlFor="custom-style-text"
                  className="block text-xs font-medium text-[#A2B3BC] mb-1.5"
                >{t('explore:referenceVault.referenceScriptSample')}{' '}</label>
                <textarea
                  id="custom-style-text"
                  rows={7}
                  value={customRawText}
                  onChange={(e) => setCustomRawText(e.target.value)}
                  placeholder={t('explore:referenceVault.pasteAnyScriptStructureHookVisual')}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </div>
            {analyzeError && (
              <p role="alert" className="text-sm text-[#FCA5A5]">
                {analyzeError}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAnalyzer(false)}
                className="px-3.5 py-2 text-sm font-medium text-[#A2B3BC] hover:text-[#F1F5F6] rounded-md cursor-pointer"
              >{t('explore:referenceVault.cancel')}{' '}</button>
              <button
                type="submit"
                disabled={isAnalyzing}
                className="inline-flex items-center gap-2 min-h-[44px] md:min-h-0 px-4 py-2 text-sm font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {isAnalyzing && <Loader2 className="w-4 h-4 animate-spin" />}
                {isAnalyzing ? t('explore:auto.analyzingScriptStyle') : t('explore:auto.extractSaveScriptStyle')}
              </button>
            </div>
          </form>
        )}

        {/* Style DNA Breakdown Grid */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6" data-testid="active-style-dna-details">
          <div className="space-y-1.5">
            <h2 className="text-xs font-semibold text-[#2BB3C0]">{t('explore:referenceVault.n01VoiceDelivery')}</h2>
            <p className="text-sm text-[#D7E2E7] leading-relaxed">{inspectedStyle.voiceTone}</p>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xs font-semibold text-[#2BB3C0]">{t('explore:referenceVault.n02OpeningHookFormula')}</h2>
            <p className="text-sm text-[#D7E2E7] leading-relaxed">{inspectedStyle.hookPattern}</p>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xs font-semibold text-[#2BB3C0]">{t('explore:referenceVault.n03VisualAestheticLighting')}</h2>
            <p className="text-sm text-[#D7E2E7] leading-relaxed">{inspectedStyle.visualSignature}</p>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xs font-semibold text-[#2BB3C0]">{t('explore:referenceVault.n04CutRhythmPacing')}</h2>
            <p className="text-sm text-[#D7E2E7] leading-relaxed">{inspectedStyle.pacingFormula}</p>
            <p className="text-xs font-mono tabular-nums text-[#7D939E] pt-1">{t('explore:referenceVault.target')}{inspectedStyle.targetDurationSeconds}s · {inspectedStyle.targetWordRange[0]}–{inspectedStyle.targetWordRange[1]}{' '}{t('explore:referenceVault.spokenWords')}{' '}</p>
          </div>
        </div>

        {/* Location Framing, Caption Formula & Signature Beat Rhythm */}
        <div className="mt-6 pt-5 border-t border-[#1A2830] grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-[#38bdf8]">{t('explore:referenceVault.locationFramingParameters')}{' '}</h3>
              <p className="text-sm text-[#C6D4DB] leading-relaxed">
                {resolvedLocationFraming}
              </p>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-[#A2B3BC]">{t('explore:referenceVault.captionFormula')}</h3>
              <p className="text-xs text-[#96AAB4] leading-relaxed">
                {inspectedStyle.captionFormula}
              </p>
            </div>
            {inspectedStyle.signaturePhrases.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-[#A2B3BC]">{t('explore:referenceVault.signatureSpokenAnchors')}</h3>
                <ul className="space-y-1 text-xs font-mono text-[#D7E2E7]">
                  {inspectedStyle.signaturePhrases.map((phrase, idx) => (
                    <li key={`${inspectedStyle.id}-phrase-${idx}`} className="text-[#C6D4DB]">
                      “{phrase}”
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#2BB3C0]">{t('explore:referenceVault.signature')}{' '}{inspectedStyle.beatStructure.length}{t('explore:referenceVault.beatCutPacingBlueprint')}{' '}</h3>
              <span className="text-[11px] font-mono tabular-nums text-[#7D939E]">
                {isInspectingActive
                  ? t('explore:auto.activeInBrainstormScriptStudio')
                  : t('explore:auto.clickSetAsActiveBlueprint')}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {inspectedStyle.beatStructure.map((beat, idx) => (
                <div
                  key={`${inspectedStyle.id}-beat-${idx}`}
                  className="bg-[#111215] border border-white/[0.09] rounded-xl p-3 space-y-1"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#f7f8f8]">{beat.section}</span>
                    <span className="text-[10px] font-mono tabular-nums text-[#8a8f98] shrink-0">
                      {beat.timeSegment}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8a8f98] leading-relaxed">{beat.purpose}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Parsed Reference Archive & Auto-Vaulted Banger Winners */}
      <section aria-labelledby="vault-archive-heading" className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 id="vault-archive-heading" className="font-display text-3xl font-bold text-[#F1F5F6]">{t('explore:referenceVault.productionBlueprintBangerVault')}{' '}</h2>
            <p className="text-sm text-[#A2B3BC] mt-0.5">
              {referenceScripts.length - bangerCount}{' '}{t('explore:referenceVault.referenceBlueprints')}{' '}{bangerCount > 0 ? (
                <>
                  {' '}
                  +{' '}
                  <span className="text-[#34D399] font-medium">
                    {t('explore:referenceVault.bangerWinnersCount', { count: bangerCount })}
                  </span>
                </>
              ) : (
                t('explore:referenceVault.bangerAutoSaveHint')
              )}{t('explore:referenceVault.cloneAnyStructureOrSparkSpin')}{' '}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            {onLoadExamplePack && !examplePackLoaded && (
              <button
                type="button"
                data-testid="load-example-pack-btn"
                onClick={onLoadExamplePack}
                className="min-h-[44px] md:min-h-0 px-3.5 py-2 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >{t('explore:referenceVault.loadExamplePack')}{' '}</button>
            )}
            <div className="relative flex-1 md:w-72">
              <Search
                aria-hidden="true"
                className="w-4 h-4 text-[#8a8f98] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('explore:referenceVault.searchVaultBangerWinners')}
                aria-label={t('explore:referenceVault.searchReferenceEpisodes')}
                className="w-full pl-9 pr-3 py-2 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] bg-[#191a1f] border border-white/[0.12] rounded-lg focus:outline-none focus:border-[#7c3aed]"
              />
            </div>
          </div>
        </div>

        {/* Segmented Category Filter Controls */}
        <div
          role="group"
          aria-label={t('explore:referenceVault.filterReferenceScriptsByCategory')}
          className="flex flex-wrap items-center gap-1 p-1 bg-[#111215] border border-white/[0.09] rounded-xl w-fit max-w-full"
        >
          {categories.map((cat) => {
            const active = categoryFilter === cat;
            const isBangerTab = cat === 'Banger Winners';
            return (
              <button
                key={cat}
                type="button"
                data-testid={isBangerTab ? 'vault-filter-bangers' : undefined}
                onClick={() => setCategoryFilter(cat)}
                className={`inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? isBangerTab
                      ? 'bg-[#22c55e] text-[#08090a] font-semibold'
                      : 'bg-[#ffffff] text-[#08090a] font-semibold'
                    : isBangerTab
                      ? 'text-[#22c55e] hover:text-[#4ade80]'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >
                {isBangerTab && <Flame className="w-3 h-3" aria-hidden="true" />}
                <span>{isBangerTab ? t('explore:auto.bangerWinners', { v1: bangerCount }) : cat}</span>
              </button>
            );
          })}
        </div>

        {/* Master-Detail Split */}
        {referenceScripts.length === 0 ? (
          <div
            data-testid="vault-empty-state"
            className="bg-[#111215] border border-white/[0.09] rounded-xl p-10 text-center space-y-3"
          >
            <h3 className="text-base font-semibold text-[#f7f8f8]">{t('explore:referenceVault.yourBlueprintBangerVaultIsClean')}{' '}</h3>
            <p className="text-sm text-[#8a8f98] max-w-lg mx-auto">{t('explore:referenceVault.scriptsYouMarkAsVerifiedBangers')}{' '}</p>
            {onLoadExamplePack && !examplePackLoaded && (
              <button
                type="button"
                data-testid="load-example-pack-empty-btn"
                onClick={onLoadExamplePack}
                className="mt-2 min-h-[44px] md:min-h-0 px-4 py-2 text-sm font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg transition-colors cursor-pointer"
              >{t('explore:referenceVault.loadExamplePack')}{' '}</button>
            )}
          </div>
        ) : filteredScripts.length === 0 ? (
          <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-10 text-center">
            <p className="text-sm text-[#8a8f98]">{t('explore:referenceVault.noEpisodesMatchYourCurrentSearch')}</p>
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('All');
                setSearchQuery('');
              }}
              className="mt-3 min-h-[44px] md:min-h-0 px-4 py-2 text-sm font-medium text-[#d0d6e0] border border-white/[0.09] bg-[#191a1f] rounded-lg hover:border-white/[0.16] cursor-pointer"
            >{t('explore:referenceVault.resetFilters')}{' '}</button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Episode Index Rail */}
            <div className="lg:col-span-4 bg-[#111215] border border-white/[0.09] rounded-xl divide-y divide-white/[0.07] overflow-y-auto max-h-[260px] lg:max-h-none">
              {filteredScripts.map((script) => {
                const isSelected = selectedScript?.id === script.id;
                const words = countSpokenWords(script.timeline);
                const isBanger = isBangerScript(script);
                const followers = getFollowersGained(script);
                const isTopFollowerDriver = script.id === topFollowerBangerId;
                return (
                  <button
                    key={script.id}
                    type="button"
                    data-testid={isBanger ? `vault-banger-item-${script.id}` : undefined}
                    onClick={() => setSelectedId(script.id)}
                    className={`w-full text-left px-4 py-3.5 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#7c3aed] ${
                      isSelected
                        ? 'bg-[#191a1f] text-[#f7f8f8]'
                        : 'hover:bg-[#191a1f]/60 text-[#d0d6e0]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div
                        className={`text-xs font-mono tabular-nums ${
                          isSelected ? 'text-[#f7f8f8]' : 'text-[#8a8f98]'
                        }`}
                      >{t('explore:referenceVault.day')}{' '}{script.dayNumber}/{script.seriesTotal} · {script.category} · {words}w
                      </div>
                      {isBanger && (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wide rounded ${
                            isTopFollowerDriver
                              ? 'text-[#070B0E] bg-[#34D399]'
                              : 'text-[#34D399] bg-[#0B221B] border border-[#34D399]/50'
                          }`}
                        >
                          <Flame className="w-2.5 h-2.5" aria-hidden="true" />
                          {isTopFollowerDriver ? '#1 Follower Driver' : t('explore:auto.bangerWinner')}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-sm font-semibold leading-snug text-[#F1F5F6]">
                      {script.title}
                    </div>
                    {isBanger &&
                    (followers > 0 || script.performanceLog?.views || script.performanceLog?.saves) ? (
                      <div className="mt-1 text-[11px] font-mono tabular-nums text-[#6EE7B7]">
                        {[
                          followers > 0 ? `+${formatCompactMetric(followers)} followers` : '',
                          script.performanceLog?.views
                            ? `${formatCompactMetric(script.performanceLog.views)} views`
                            : '',
                          script.performanceLog?.saves
                            ? `${formatCompactMetric(script.performanceLog.saves)} saves`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    ) : (
                      script.subtitle && (
                        <div className="mt-0.5 text-xs text-[#7D939E]">
                          {script.subtitle}
                        </div>
                      )
                    )}
                  </button>
                );
              })}
            </div>

            {/* Selected Blueprint Full Sheet */}
            {selectedScript && (
              <article className="lg:col-span-8 bg-[#111215] border border-white/[0.09] rounded-xl p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-white/[0.08] pb-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="text-xs font-mono tabular-nums text-[#2BB3C0]">{t('explore:referenceVault.day')}{' '}{selectedScript.dayNumber}{' '}{t('explore:referenceVault.of')}{' '}{selectedScript.seriesTotal} · {selectedScript.category} · {selectedWordCount}{' '}{t('explore:referenceVault.words2')}{selectedEstSec}s
                      </div>
                      {isBangerScript(selectedScript) && (
                        <span
                          data-testid="vault-detail-banger-badge"
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono font-semibold uppercase tracking-wide rounded ${
                            selectedScript.id === topFollowerBangerId
                              ? 'text-[#070B0E] bg-[#34D399]'
                              : 'text-[#34D399] bg-[#0B221B] border border-[#34D399]/50'
                          }`}
                        >
                          <Flame className="w-3 h-3" aria-hidden="true" />
                          {selectedScript.id === topFollowerBangerId
                            ? '#1 Follower-Driver Reference'
                            : t('explore:auto.autoVaultedBangerWinner')}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 font-display text-3xl font-bold text-[#F1F5F6]">
                      {selectedScript.title}
                    </h3>
                    {selectedScript.subtitle && (
                      <p className="text-sm text-[#A2B3BC] mt-0.5">{selectedScript.subtitle}</p>
                    )}
                    {isBangerScript(selectedScript) && selectedScript.performanceLog && (
                      <div
                        data-testid="vault-detail-performance-stats"
                        className="mt-3 p-3 rounded-md bg-[#0B221B]/65 border border-[#34D399]/35 space-y-1"
                      >
                        <div className="text-[11px] font-mono uppercase tracking-wider text-[#34D399]">{t('explore:referenceVault.provenWinnerStats')}{' '}{selectedScript.performanceLog.followersGained
                            ? ` · +${formatCompactMetric(selectedScript.performanceLog.followersGained)} followers`
                            : ''}
                          {selectedScript.performanceLog.views
                            ? ` · ${formatCompactMetric(selectedScript.performanceLog.views)} views`
                            : ''}
                          {selectedScript.performanceLog.saves
                            ? ` · ${formatCompactMetric(selectedScript.performanceLog.saves)} saves`
                            : ''}
                        </div>
                        {selectedScript.performanceLog.lesson && (
                          <p className="text-xs text-[#D1FAE5] leading-relaxed">{t('explore:referenceVault.whyItWon')}{' '}{selectedScript.performanceLog.lesson}
                          </p>
                        )}
                      </div>
                    )}
                    <p className="mt-3 text-sm text-[#D7E2E7] leading-relaxed">
                      <span className="font-semibold text-[#F1F5F6]">{t('explore:referenceVault.goal')}{' '}</span>
                      {selectedScript.goal}
                    </p>
                  </div>

                  <div className="flex flex-wrap sm:flex-col items-stretch gap-2 shrink-0">
                    {onBuildInStudio && (
                      <button
                        type="button"
                        data-testid={`blueprint-build-studio-btn-${selectedScript.id}`}
                        onClick={() => onBuildInStudio(selectedScript)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-4 py-2 text-sm font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('explore:referenceVault.buildInStudio')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onCloneToStudio(selectedScript)}
                      className="min-h-[44px] md:min-h-[38px] px-4 py-2 text-sm font-semibold text-[#f7f8f8] bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >{t('explore:referenceVault.cloneIntoStudio')}{' '}</button>
                    <button
                      type="button"
                      onClick={() => onBrainstormFromReference(selectedScript)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-4 py-2 text-sm font-medium text-[#d0d6e0] hover:text-[#f7f8f8] bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >{t('explore:referenceVault.brainstormSpinOff')}{' '}<ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* 1. Studio & Visual Setup */}
                <div className="space-y-3">
                  <h4 className="font-display text-xl font-bold text-[#F1F5F6]">{t('explore:referenceVault.n1StudioVisualSetup')}{' '}</h4>
                  <dl className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                    <div className="space-y-1">
                      <dt className="text-xs font-semibold text-[#7D939E]">{t('explore:referenceVault.framingLighting')}</dt>
                      <dd className="text-[#D7E2E7] leading-relaxed">
                        {selectedScript.studioSetup.framingAndLighting}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-semibold text-[#7D939E]">{t('explore:referenceVault.bRollNeeded')}</dt>
                      <dd className="text-[#D7E2E7] leading-relaxed">
                        {selectedScript.studioSetup.bRollNeeded}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* 2. Second-by-Second Timeline */}
                <div className="space-y-3">
                  <h4 className="font-display text-xl font-bold text-[#F1F5F6]">{t('explore:referenceVault.n2SecondBySecondScriptVisual')}{' '}</h4>

                  {/* Mobile & Portrait Tablet Stacked Beat Cards (< lg) */}
                  <div className="lg:hidden space-y-3">
                    {selectedScript.timeline.map((beat) => (
                      <div
                        key={beat.id}
                        className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-4 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-[#1A2830] pb-1.5">
                          <span className="font-mono text-xs tabular-nums text-[#8CA0AB]">
                            {beat.timeSegment}
                          </span>
                          <span className="text-xs font-semibold text-[#2BB3C0]">
                            {beat.section}
                          </span>
                        </div>
                        <p className="text-sm text-[#F1F5F6] leading-relaxed">
                          “{beat.spokenScript}”
                        </p>
                        <div className="font-mono text-xs font-medium text-[#38bdf8]">
                          {beat.onScreenText}
                        </div>
                        <p className="text-xs text-[#A2B3BC] leading-relaxed">{beat.visualCue}</p>
                      </div>
                    ))}
                  </div>

                  {/* Desktop & Landscape Tablet Table (lg+) */}
                  <div className="hidden lg:block overflow-x-auto border border-white/[0.09] rounded-xl">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-[#191a1f] border-b border-white/[0.09] text-xs font-semibold text-[#8a8f98]">
                          <th className="py-2.5 px-3 whitespace-nowrap">{t('explore:referenceVault.time')}</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">{t('explore:referenceVault.section')}</th>
                          <th className="py-2.5 px-3">{t('explore:referenceVault.visualCueBRoll')}</th>
                          <th className="py-2.5 px-3">{t('explore:referenceVault.onScreenText')}</th>
                          <th className="py-2.5 px-3">{t('explore:referenceVault.spokenScript')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.07]">
                        {selectedScript.timeline.map((beat, idx) => (
                          <tr
                            key={beat.id}
                            className={`align-top ${idx % 2 === 1 ? 'bg-[#08090a]' : 'bg-[#111215]'}`}
                          >
                            <td className="py-3 px-3 font-mono text-xs tabular-nums text-[#8a8f98] whitespace-nowrap">
                              {beat.timeSegment}
                            </td>
                            <td className="py-3 px-3 font-semibold text-[#d0d6e0] whitespace-nowrap">
                              {beat.section}
                            </td>
                            <td className="py-3 px-3 text-[#d0d6e0] leading-relaxed min-w-[160px]">
                              {beat.visualCue}
                            </td>
                            <td className="py-3 px-3 font-mono text-xs font-medium text-[#c4b5fd] min-w-[120px]">
                              {beat.onScreenText}
                            </td>
                            <td className="py-3 px-3 text-[#f7f8f8] leading-relaxed min-w-[220px]">
                              “{beat.spokenScript}”
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 3. Caption */}
                <div className="space-y-3 pt-2 border-t border-white/[0.08]">
                  <div className="flex items-center justify-between gap-4">
                    <h4 className="font-display text-xl font-semibold tracking-tight text-[#f7f8f8]">{t('explore:referenceVault.captionForDay')}{' '}{selectedScript.dayNumber}
                    </h4>
                    <button
                      type="button"
                      onClick={handleCopyCaption}
                      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-1.5 text-xs font-medium text-[#d0d6e0] bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] rounded-lg transition-colors cursor-pointer"
                    >
                      {copiedCaption ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#22c55e]" />{t('explore:referenceVault.copied')}{' '}</>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />{t('explore:referenceVault.copyCaption')}{' '}</>
                      )}
                    </button>
                  </div>
                  <div className="text-sm text-[#d0d6e0] leading-relaxed whitespace-pre-line bg-[#08090a] border border-white/[0.09] rounded-xl p-4">
                    {selectedScript.caption}
                  </div>
                </div>
              </article>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
