import React, { useEffect, useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Film,
  Loader2,
  Pencil,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  GravityAiCutNotes,
  GravityPacingPreset,
  GravityResolutionPreset,
  GravitySessionConfig,
  ProductionSettings,
  ScriptBlueprint,
} from '../types/script';
import { aiFetch } from '../utils/aiClientUtils';
import {
  GRAVITY_MASTER_PROMPT_STORAGE_KEY,
  GRAVITY_PACING_OPTIONS,
  GRAVITY_RESOLUTION_OPTIONS,
  assembleGravityEditPrompt,
  computeGravityScriptSignature,
  getDefaultGravityMasterPromptForNle,
  getDefaultGravityPacingPreset,
  getDefaultGravityTimelineName,
  parseGravityPromptSections,
  resolveBeatDisplaySecondsForGravity,
} from '../utils/gravityPromptUtils';

export interface GravityEditPromptCardProps {
  script: ScriptBlueprint;
  effectiveTotalSeconds: number;
  productionSettings: ProductionSettings;
  editingSoftware?: string;
  ultraEcoMode?: boolean;
  compactInspector?: boolean;
  onUpdateScript: (updated: ScriptBlueprint) => void;
  onUpdateProductionSettings?: (next: ProductionSettings) => void;
}

function loadFallbackMasterPrompt(): string {
  try {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(GRAVITY_MASTER_PROMPT_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function saveFallbackMasterPrompt(value: string): void {
  try {
    if (typeof window === 'undefined') return;
    if (value.trim()) {
      window.localStorage.setItem(GRAVITY_MASTER_PROMPT_STORAGE_KEY, value);
    } else {
      window.localStorage.removeItem(GRAVITY_MASTER_PROMPT_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export const GravityEditPromptCard: React.FC<GravityEditPromptCardProps> = ({
  script,
  effectiveTotalSeconds,
  productionSettings,
  editingSoftware,
  ultraEcoMode = true,
  compactInspector = false,
  onUpdateScript,
  onUpdateProductionSettings,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const normalizedNle = (editingSoftware || '').trim().toLowerCase();
  const isDaVinciEditor =
    editingSoftware === undefined || normalizedNle === 'davinci resolve';
  const activeEditorLabel =
    normalizedNle === 'other'
      ? 'Mobile / General Editor'
      : (editingSoftware || '').trim() || 'DaVinci Resolve';
  const defaultTemplateForNle = useMemo(
    () =>
      getDefaultGravityMasterPromptForNle(
        editingSoftware === undefined ? 'DaVinci Resolve' : editingSoftware
      ),
    [editingSoftware]
  );
  const [isExpanded, setIsExpanded] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showMasterEditor, setShowMasterEditor] = useState(false);

  const [localMasterFallback, setLocalMasterFallback] = useState<string>(() =>
    loadFallbackMasterPrompt()
  );

  const activeMasterPrompt = useMemo(() => {
    const fromSettings = (productionSettings.gravityMasterPrompt || '').trim();
    if (fromSettings) return productionSettings.gravityMasterPrompt!;
    if (localMasterFallback.trim()) return localMasterFallback;
    return defaultTemplateForNle;
  }, [productionSettings.gravityMasterPrompt, localMasterFallback, defaultTemplateForNle]);

  const isUsingCustomMaster = activeMasterPrompt.trim() !== defaultTemplateForNle.trim();

  const [masterDraft, setMasterDraft] = useState<string>(activeMasterPrompt);
  const [masterSavedNotice, setMasterSavedNotice] = useState(false);

  const [isGeneratingCutNotes, setIsGeneratingCutNotes] = useState(false);
  const [cutNotesError, setCutNotesError] = useState<string | null>(null);

  useEffect(() => {
    if (!showMasterEditor) {
      setMasterDraft(activeMasterPrompt);
    }
  }, [activeMasterPrompt, showMasterEditor]);

  const session: GravitySessionConfig = script.gravitySession || {};
  const defaultTimelineName = isDaVinciEditor
    ? getDefaultGravityTimelineName(script.title)
    : (script.title || '').trim() || 'Untitled Video';
  const effectiveTimelineName =
    session.timelineName !== undefined ? session.timelineName : defaultTimelineName;
  const effectivePacing: GravityPacingPreset =
    session.pacingPreset || getDefaultGravityPacingPreset(effectiveTotalSeconds);
  const effectiveResolution: GravityResolutionPreset = session.resolutionPreset || '1080p 9:16';

  const currentScriptSignature = useMemo(
    () => computeGravityScriptSignature(script),
    [script.timeline, script.productionFormat]
  );

  const aiCutNotes = script.gravityAiCutNotes;
  const isAiCutNotesOutOfSync = Boolean(
    aiCutNotes?.markdown && aiCutNotes.scriptSignature !== currentScriptSignature
  );

  const mergedPrompt = useMemo(
    () =>
      assembleGravityEditPrompt({
        script,
        masterPrompt: activeMasterPrompt,
        editingSoftware: editingSoftware === undefined ? 'DaVinci Resolve' : editingSoftware,
        effectiveTotalSeconds,
        includeAiCutNotes: true,
      }),
    [script, activeMasterPrompt, editingSoftware, effectiveTotalSeconds]
  );

  const structuredSections = useMemo(
    () => parseGravityPromptSections(mergedPrompt),
    [mergedPrompt]
  );

  const plainTextForCopy = useMemo(
    () =>
      structuredSections
        .map((sec) => `${sec.title.toUpperCase()}\n${sec.items.join('\n')}`)
        .join('\n\n'),
    [structuredSections]
  );

  const updateSession = (patch: Partial<GravitySessionConfig>) => {
    onUpdateScript({
      ...script,
      gravitySession: {
        ...(script.gravitySession || {}),
        ...patch,
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCopyPrompt = async () => {
    const textToCopy = isDaVinciEditor ? mergedPrompt : plainTextForCopy;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback copy via temporary textarea if clipboard API is restricted
      try {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        // ignore clipboard failure
      }
    }
  };

  const handleSaveMasterPrompt = () => {
    const cleaned = masterDraft.trim();
    const isDefault = !cleaned || cleaned === defaultTemplateForNle.trim();
    const nextStoredValue = isDefault ? '' : cleaned;

    saveFallbackMasterPrompt(nextStoredValue);
    setLocalMasterFallback(nextStoredValue);

    if (onUpdateProductionSettings) {
      const nextSettings: ProductionSettings = {
        ...productionSettings,
        gravityMasterPrompt: nextStoredValue || undefined,
      };
      onUpdateProductionSettings(nextSettings);
    }

    setMasterSavedNotice(true);
    window.setTimeout(() => setMasterSavedNotice(false), 1800);
    setShowMasterEditor(false);
  };

  const handleResetMasterPrompt = () => {
    setMasterDraft(defaultTemplateForNle);
    saveFallbackMasterPrompt('');
    setLocalMasterFallback('');
    if (onUpdateProductionSettings) {
      onUpdateProductionSettings({
        ...productionSettings,
        gravityMasterPrompt: undefined,
      });
    }
    setMasterSavedNotice(true);
    window.setTimeout(() => setMasterSavedNotice(false), 1800);
  };

  const handleGenerateAiCutNotes = async () => {
    if (isGeneratingCutNotes) return;
    setCutNotesError(null);
    setIsExpanded(true);
    setIsGeneratingCutNotes(true);

    try {
      const beatsPayload = (script.timeline || []).map((beat, idx) => ({
        beatNumber: idx + 1,
        section: beat.section || `Beat ${idx + 1}`,
        timeSegment: beat.timeSegment || '',
        targetSeconds: resolveBeatDisplaySecondsForGravity(beat, script.productionFormat),
        spokenScript:
          script.productionFormat === 'voiceover_broll'
            ? beat.voiceover || beat.spokenScript || ''
            : beat.spokenScript || '',
        visualCue: beat.visualCue || '',
        rhythmPhrases: Array.isArray(beat.rhythmPhrases) ? beat.rhythmPhrases : [],
      }));

      if (beatsPayload.length === 0) {
        throw new Error('Add at least one script beat before generating AI Cut Notes.');
      }

      const res = await aiFetch('/api/scripts/gravity-cut-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scriptTitle: script.title || 'Untitled Video',
          pacingPreset: effectivePacing,
          resolutionPreset: effectiveResolution,
          beats: beatsPayload,
          ecoMode: ultraEcoMode,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate AI Cut Notes.');
      }

      const markdown = typeof data.markdown === 'string' ? data.markdown.trim() : '';
      if (!markdown) {
        throw new Error('AI Cut Notes returned an empty plan. Please try again.');
      }

      const nextCutNotes: GravityAiCutNotes = {
        markdown,
        generatedAt: new Date().toISOString(),
        scriptSignature: currentScriptSignature,
        pacingPreset: effectivePacing,
        resolutionPreset: effectiveResolution,
      };

      onUpdateScript({
        ...script,
        gravityAiCutNotes: nextCutNotes,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setCutNotesError(err instanceof Error ? err.message : 'Failed to generate AI Cut Notes.');
    } finally {
      setIsGeneratingCutNotes(false);
    }
  };

  const handleClearAiCutNotes = () => {
    onUpdateScript({
      ...script,
      gravityAiCutNotes: undefined,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <section
      data-testid="gravity-edit-prompt-card"
      className="bg-[#090F13] border border-[#1E2E37] rounded-lg overflow-hidden"
    >
      {/* Header — Always shows Title, Expand Toggle, and Quick Actions */}
      <div className="px-4 py-3.5 bg-[#0D1418] border-b border-[#1A2830] flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          data-testid="gravity-card-toggle"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer group focus-visible:outline-none"
        >
          <span className="p-1.5 rounded-md bg-[#111B21] border border-[#24353F] text-[#D7E2E7] group-hover:border-[#2BB3C0] transition-colors shrink-0">
            <Film className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#F1F5F6] tracking-tight">
                {activeEditorLabel} · {isDaVinciEditor ? t('studio:auto.gravityEditPrompt') : t('studio:auto.editGuide')}
              </h2>
              {isExpanded ? (
                <ChevronUp className="w-4 h-4 text-[#8CA0AB] shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#8CA0AB] shrink-0" aria-hidden="true" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#8CA0AB] font-mono tabular-nums">
              <span>{t('studio:gravityEdit.liveSyncedWithTimeline')}</span>
              <span aria-hidden="true">·</span>
              <span>{script.timeline.length}{' '}{t('studio:gravityEdit.beats')}</span>
              <span aria-hidden="true">·</span>
              <span>~{effectiveTotalSeconds}s</span>
              {aiCutNotes?.markdown && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={isAiCutNotesOutOfSync ? 'text-[#38bdf8]' : 'text-[#34D399]'}>
                    {isAiCutNotesOutOfSync ? t('studio:auto.aiCutNotesOutOf') : t('studio:auto.aiCutNotesAttached')}
                  </span>
                </>
              )}
            </div>
          </div>
        </button>

        <div
          className={
            compactInspector
              ? 'w-full grid grid-cols-1 gap-2 pt-1'
              : 'flex flex-wrap items-center gap-2'
          }
        >
          {isAiCutNotesOutOfSync && (
            <span
              data-testid="gravity-cut-notes-out-of-sync"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38bdf8] whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {t('studio:gravityEdit.outOfSyncRegenerate')}
            </span>
          )}

          <div
            className={
              compactInspector
                ? 'grid grid-cols-2 gap-2'
                : 'flex flex-wrap items-center gap-2'
            }
          >
            <button
              type="button"
              data-testid="gravity-generate-cut-notes-btn"
              onClick={() => void handleGenerateAiCutNotes()}
              disabled={isGeneratingCutNotes}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 text-[11px] font-medium text-[#D7E2E7] bg-[#111B21] border border-white/[0.1] hover:border-[#2BB3C0] rounded-lg cursor-pointer transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {isGeneratingCutNotes ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0] shrink-0" aria-hidden="true" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {isGeneratingCutNotes
                  ? 'Directing...'
                  : aiCutNotes?.markdown
                    ? t('studio:auto.regenerateCuts')
                    : t('studio:auto.generateAiCutNotes')}
              </span>
            </button>

            <button
              type="button"
              data-testid="gravity-edit-master-btn"
              onClick={() => {
                setIsExpanded(true);
                setMasterDraft(activeMasterPrompt);
                setShowMasterEditor((prev) => !prev);
              }}
              className={`inline-flex items-center justify-center gap-1.5 h-8 px-2.5 text-[11px] font-medium rounded-lg border cursor-pointer transition-colors whitespace-nowrap ${
                showMasterEditor
                  ? 'bg-[#17242C] text-[#F1F5F6] border-[#2BB3C0]'
                  : 'bg-[#111B21] text-[#A2B3BC] border-white/[0.1] hover:text-[#F1F5F6] hover:border-[#2BB3C0]'
              }`}
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t('studio:gravityEdit.editMasterPrompt')}</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="gravity-copy-prompt-btn"
            onClick={() => void handleCopyPrompt()}
            className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#F1F5F6] hover:bg-white rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
              compactInspector ? 'w-full' : 'shrink-0'
            }`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" aria-hidden="true" />
                <span>{t('studio:gravityEdit.copiedGravityPrompt')}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('studio:gravityEdit.copyGravityPrompt')}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="p-4 space-y-4">
          {/* Per-Video Session Input Controls (cleanly stacked in inspector, 2-col on wide full view) */}
          <div
            className={
              compactInspector
                ? 'space-y-4 pb-4 border-b border-white/[0.08]'
                : 'grid grid-cols-1 md:grid-cols-2 gap-3.5 pb-4 border-b border-white/[0.08]'
            }
          >
            <div className="space-y-1.5">
              <label
                htmlFor="gravity-footage-filename"
                className="block text-xs font-medium text-[#A2B3BC]"
              >
                {isDaVinciEditor
                  ? t('studio:auto.footageFileNameOnPc')
                  : t('studio:auto.sourceClipProjectFileOptional')}
              </label>
              <input
                id="gravity-footage-filename"
                data-testid="gravity-footage-input"
                type="text"
                value={session.footageFileName || ''}
                onChange={(e) => updateSession({ footageFileName: e.target.value })}
                placeholder={t('studio:gravityEdit.eGClip01Mp4Or')}
                className="w-full px-3 py-2 text-xs font-mono text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="gravity-timeline-name"
                  className="block text-xs font-medium text-[#A2B3BC]"
                >
                  {t('studio:gravityEdit.timelineName')}
                </label>
                {session.timelineName !== undefined && session.timelineName !== defaultTimelineName && (
                  <button
                    type="button"
                    onClick={() => updateSession({ timelineName: undefined })}
                    className="text-[11px] text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                  >
                    {t('studio:gravityEdit.syncWithVideoTitle')}
                  </button>
                )}
              </div>
              <input
                id="gravity-timeline-name"
                data-testid="gravity-timeline-name-input"
                type="text"
                value={effectiveTimelineName}
                onChange={(e) => updateSession({ timelineName: e.target.value })}
                placeholder={defaultTimelineName}
                className="w-full px-3 py-2 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
              />
            </div>

            {/* Target Pacing Selector — 3 clean stacked radio cards */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#A2B3BC]">{t('studio:gravityEdit.targetPacing')}</span>
                {!session.pacingPreset && (
                  <span className="text-[11px] font-mono text-[#6D828D]">
                    {t('studio:gravityEdit.auto')}{effectiveTotalSeconds < 90 ? '< 90s' : '90s+'})
                  </span>
                )}
              </div>
              <div
                role="radiogroup"
                aria-label={t('studio:gravityEdit.targetPacing')}
                className="space-y-1.5"
              >
                {GRAVITY_PACING_OPTIONS.map((opt) => {
                  const active = effectivePacing === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`gravity-pacing-${opt.id}`}
                      onClick={() => updateSession({ pacingPreset: opt.id })}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#14232C] border-[#2BB3C0]/60 text-[#F1F5F6] font-semibold'
                          : 'bg-[#0D1418] border-white/[0.08] text-[#A2B3BC] hover:text-[#F1F5F6] hover:border-white/[0.16]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                            active ? 'border-[#2BB3C0]' : 'border-[#4B606B]'
                          }`}
                        >
                          {active && <span className="w-1.5 h-1.5 rounded-full bg-[#2BB3C0]" />}
                        </span>
                        <span className="truncate">{opt.shortLabel}</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[#7D939E] shrink-0">
                        {opt.deadAirSeconds}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Base Resolution / Framing — Two clean side-by-side 2-button segmented groups (zero overlap) */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#A2B3BC]">
                {t('studio:gravityEdit.baseResolutionFraming')}
              </span>
              {(() => {
                const activeRes: '1080p' | '4K' = effectiveResolution.startsWith('4K')
                  ? '4K'
                  : '1080p';
                const activeFrame: '9:16' | '16:9' = effectiveResolution.includes('16:9')
                  ? '16:9'
                  : '9:16';
                return (
                  <div
                    data-testid="gravity-resolution-framing-groups"
                    className="grid grid-cols-2 gap-2.5"
                  >
                    <div className="space-y-1">
                      <span className="block text-[10px] font-mono uppercase tracking-[0.1em] text-[#6D828D]">
                        {t('studio:gravityEdit.resolution')}
                      </span>
                      <div
                        role="group"
                        aria-label={t('studio:gravityEdit.resolution')}
                        className="grid grid-cols-2 gap-1 p-1 bg-[#0D1418] border border-white/[0.08] rounded-lg"
                      >
                        {(['1080p', '4K'] as const).map((resVal) => {
                          const isSelected = activeRes === resVal;
                          return (
                            <button
                              key={resVal}
                              type="button"
                              aria-pressed={isSelected}
                              data-testid={`gravity-resolution-${resVal}`}
                              onClick={() =>
                                updateSession({
                                  resolutionPreset:
                                    `${resVal} ${activeFrame}` as GravityResolutionPreset,
                                })
                              }
                              className={`h-7 px-2 text-[11px] font-mono tabular-nums rounded-md transition-colors cursor-pointer whitespace-nowrap text-center ${
                                isSelected
                                  ? 'bg-[#F1F5F6] text-[#070B0E] font-semibold'
                                  : 'text-[#8CA0AB] hover:text-[#F1F5F6] hover:bg-[#142027]'
                              }`}
                            >
                              {resVal}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-mono uppercase tracking-[0.1em] text-[#6D828D]">
                        {t('studio:gravityEdit.framing')}
                      </span>
                      <div
                        role="group"
                        aria-label={t('studio:gravityEdit.framing')}
                        className="grid grid-cols-2 gap-1 p-1 bg-[#0D1418] border border-white/[0.08] rounded-lg"
                      >
                        {(['9:16', '16:9'] as const).map((frameVal) => {
                          const isSelected = activeFrame === frameVal;
                          return (
                            <button
                              key={frameVal}
                              type="button"
                              aria-pressed={isSelected}
                              data-testid={`gravity-framing-${frameVal.replace(':', '-')}`}
                              onClick={() =>
                                updateSession({
                                  resolutionPreset:
                                    `${activeRes} ${frameVal}` as GravityResolutionPreset,
                                })
                              }
                              className={`h-7 px-2 text-[11px] font-mono tabular-nums rounded-md transition-colors cursor-pointer whitespace-nowrap text-center ${
                                isSelected
                                  ? 'bg-[#F1F5F6] text-[#070B0E] font-semibold'
                                  : 'text-[#8CA0AB] hover:text-[#F1F5F6] hover:bg-[#142027]'
                              }`}
                            >
                              {frameVal}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Editable Master Prompt Template Drawer */}
          {showMasterEditor && (
            <div
              data-testid="gravity-master-editor-drawer"
              className="space-y-2.5 pb-4 border-b border-[#1A2830]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-[#F1F5F6]">
                    {t('studio:gravityEdit.master')}{' '}{activeEditorLabel}{' '}{t('studio:gravityEdit.promptTemplate')}
                  </h3>
                  <p className="text-[11px] text-[#8CA0AB]">
                    {t('studio:gravityEdit.appliesAcrossAllScriptsSessionInputs')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="gravity-reset-master-btn"
                    onClick={handleResetMasterPrompt}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] rounded-md cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    {t('studio:gravityEdit.resetToDefault')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMasterDraft(activeMasterPrompt);
                      setShowMasterEditor(false);
                    }}
                    className="px-2.5 py-1 text-xs text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                  >
                    {t('studio:gravityEdit.cancel')}
                  </button>
                  <button
                    type="button"
                    data-testid="gravity-save-master-btn"
                    onClick={handleSaveMasterPrompt}
                    className="px-3 py-1 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3DC7D4] rounded-md cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {t('studio:gravityEdit.saveMasterTemplate')}
                  </button>
                </div>
              </div>

              <label htmlFor="gravity-master-template-textarea" className="sr-only">
                {t('studio:gravityEdit.master')}{' '}{activeEditorLabel}{' '}{t('studio:gravityEdit.promptTemplate2')}
              </label>
              <textarea
                id="gravity-master-template-textarea"
                data-testid="gravity-master-template-textarea"
                rows={12}
                value={masterDraft}
                onChange={(e) => setMasterDraft(e.target.value)}
                className="w-full px-3 py-2.5 font-mono text-xs leading-relaxed text-[#E2EBEE] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
              />
            </div>
          )}

          {masterSavedNotice && (
            <div className="text-xs text-[#34D399] font-medium">
              {t('studio:gravityEdit.master')}{' '}{activeEditorLabel}{' '}{t('studio:gravityEdit.templateSaved')}
            </div>
          )}

          {cutNotesError && (
            <div
              role="alert"
              className="px-3 py-2 rounded-md bg-[#261215] border border-[#EF4444]/40 text-xs text-[#FCA5A5]"
            >
              {cutNotesError}
            </div>
          )}

          {/* Real-Time Auto-Merged Output Preview (Bordered Scrollable Card + 1-Tap Copy Guide) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8CA0AB]">
              <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
                <span className="text-[#D7E2E7] font-semibold">
                  {isDaVinciEditor ? t('studio:auto.liveMergedEditPlan') : t('studio:auto.liveEditingGuide')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{structuredSections.length}{' '}{t('studio:gravityEdit.sections')}</span>
              </div>
              <div className="flex items-center gap-2">
                {aiCutNotes?.markdown && (
                  <button
                    type="button"
                    onClick={handleClearAiCutNotes}
                    className="inline-flex items-center gap-1 text-[11px] text-[#8CA0AB] hover:text-[#F87171] cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>{t('studio:gravityEdit.clearCuts')}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="gravity-copy-guide-btn"
                  onClick={() => void handleCopyPrompt()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#7DE3ED] bg-[#0D1418] hover:bg-[#14232C] border border-[#2BB3C0]/40 rounded-md cursor-pointer transition-colors whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-[#34D399]" aria-hidden="true" />
                      <span>{t('studio:gravityEdit.copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      <span>{t('studio:gravityEdit.copyGuide')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div
              data-testid="gravity-merged-prompt-preview"
              className="w-full max-h-[420px] overflow-y-auto space-y-2.5 rounded-xl border border-white/[0.08] bg-[#060A0D] p-3"
            >
              {structuredSections.map((section, sIdx) => (
                <div
                  key={`${section.title}-${sIdx}`}
                  className="rounded-xl bg-[#060A0D] border border-[#1A2830] p-3.5 space-y-1.5"
                >
                  <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#2BB3C0]">
                    {section.title}
                  </div>
                  <div className="space-y-1.5 text-xs leading-relaxed text-[#D7E2E7]">
                    {section.items.map((line, lIdx) => (
                      <p
                        key={lIdx}
                        className={
                          line.startsWith('[Beat ')
                            ? 'font-mono text-[11px] font-semibold text-[#38bdf8] pt-1.5 first:pt-0'
                            : 'text-[#D7E2E7]'
                        }
                      >
                        {line}
                      </p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
