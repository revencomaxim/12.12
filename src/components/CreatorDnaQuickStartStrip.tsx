import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  FileText,
  Sparkles,
  TrendingUp,
  Wand2,
} from 'lucide-react';
import type { CreatorProfileRecord } from '../types/creatorPersonalization';
import {
  CREATOR_DNA_QUICK_PRESETS,
  buildCreatorDnaBriefText,
  computeCreatorDnaReadiness,
  type CreatorDnaPresetId,
  type DnaPersonalizationSubTabId,
} from '../utils/creatorDnaPulseModel';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface CreatorDnaQuickStartStripProps {
  record: CreatorProfileRecord;
  activeSubTab: DnaPersonalizationSubTabId;
  onSelectSubTab: (tab: DnaPersonalizationSubTabId) => void;
  onApplyPreset: (presetId: CreatorDnaPresetId, mode: 'fill-missing' | 'replace') => void;
  onOpenChannelPulse?: () => void;
  onOpenScriptStudio?: () => void;
}

export const CreatorDnaQuickStartStrip: React.FC<CreatorDnaQuickStartStripProps> = ({
  record,
  activeSubTab,
  onSelectSubTab,
  onApplyPreset,
  onOpenChannelPulse,
  onOpenScriptStudio,
}) => {
  useRequireNamespace('workspace');
  useRequireNamespace('settings');
  const { t, language } = useLanguage();
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [applyMode, setApplyMode] = useState<'fill-missing' | 'replace'>('fill-missing');
  const [appliedPresetId, setAppliedPresetId] = useState<CreatorDnaPresetId | null>(null);
  const [copiedBrief, setCopiedBrief] = useState(false);

  const readiness = useMemo(() => computeCreatorDnaReadiness(record), [record, language, t]);

  const handleCopyBrief = async () => {
    const text = buildCreatorDnaBriefText(record);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for non-secure preview contexts
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } finally {
        document.body.removeChild(textarea);
      }
    }
    setCopiedBrief(true);
    window.setTimeout(() => setCopiedBrief(false), 2200);
  };

  const handleApply = (presetId: CreatorDnaPresetId) => {
    onApplyPreset(presetId, applyMode);
    setAppliedPresetId(presetId);
    window.setTimeout(() => setAppliedPresetId(null), 2400);
  };

  const statusTone =
    readiness.score >= 88
      ? 'text-emerald-300 bg-emerald-500/12 border-emerald-400/30'
      : readiness.score >= 60
        ? 'text-sky-300 bg-sky-500/12 border-sky-400/30'
        : 'text-cyan-200 bg-cyan-500/12 border-cyan-400/30';

  const barTone =
    readiness.score >= 88
      ? 'bg-emerald-400'
      : readiness.score >= 60
        ? 'bg-sky-400'
        : 'bg-cyan-400';

  return (
    <section
      aria-label={t('workspace:dnaQuickStart.creatorDnaReadinessAndQuick')}
      data-testid="dna-readiness-strip"
      className="pt-4 border-t border-white/[0.06] space-y-3.5"
    >
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
        {/* Readiness Score + Bar */}
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">{t('workspace:dnaQuickStart.dnaReadiness')}</span>
            <span
              data-testid="dna-readiness-score"
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-mono font-semibold tabular-nums ${statusTone}`}
            >
              <span>{readiness.score}%</span>
              <span aria-hidden="true">·</span>
              <span>{readiness.statusLabel}</span>
            </span>
            <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
              {readiness.completedCount}/{readiness.totalCount}{' '}{t('workspace:dnaQuickStart.blocksCalibrated')}</span>
          </div>

          <div className="w-full max-w-md h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${barTone}`}
              style={{ width: `${Math.max(4, readiness.score)}%` }}
            />
          </div>

          <p className="text-xs text-[#94A3B8] leading-relaxed">
            {readiness.nextActionHint}
          </p>
        </div>

        {/* Fast-Path Actions */}
        <div className="flex flex-wrap items-center gap-2 max-w-full">
          <button
            type="button"
            aria-expanded={presetsOpen}
            data-testid="dna-presets-toggle-btn"
            onClick={() => setPresetsOpen((v) => !v)}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] md:min-h-[36px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
              presetsOpen
                ? 'bg-sky-500/18 border-sky-400/50 text-sky-200'
                : 'bg-[#07090D] border-sky-400/35 hover:border-sky-400/65 text-sky-200'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>{t('workspace:dnaQuickStart.quickStartPresets')}</span>
            {presetsOpen ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>

          <button
            type="button"
            data-testid="dna-copy-brief-btn"
            onClick={() => void handleCopyBrief()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] md:min-h-[36px] px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] hover:border-white/[0.2] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer"
          >
            {copiedBrief ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-emerald-300">{t('workspace:dnaQuickStart.briefCopied')}</span>
              </>
            ) : (
              <>
                <ClipboardCopy className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                <span>{t('workspace:dnaQuickStart.copyVoiceBrief')}</span>
              </>
            )}
          </button>

          {onOpenChannelPulse && (
            <button
              type="button"
              data-testid="dna-open-pulse-btn"
              onClick={onOpenChannelPulse}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] md:min-h-[36px] px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] hover:border-sky-400/45 text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer"
            >
              <TrendingUp className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>{t('workspace:dnaQuickStart.channelPulse')}</span>
            </button>
          )}

          {onOpenScriptStudio && (
            <button
              type="button"
              data-testid="dna-open-studio-btn"
              onClick={onOpenScriptStudio}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] md:min-h-[36px] px-3 py-1.5 rounded-xl bg-cyan-500/12 border border-cyan-400/30 hover:border-cyan-400/60 text-xs font-medium text-cyan-200 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>{t('workspace:dnaQuickStart.writeScript')}</span>
              <ArrowRight className="w-3 h-3 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* Missing-Block Jump Strip */}
      {readiness.missingChecks.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#64748B] mr-1">{t('workspace:dnaQuickStart.jumpToFinish')}</span>
          {readiness.missingChecks.slice(0, 5).map((item) => {
            const isCurrentTab = activeSubTab === item.tab;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`dna-missing-chip-${item.id}`}
                onClick={() => onSelectSubTab(item.tab)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                  isCurrentTab
                    ? 'border-sky-400/45 bg-sky-500/12 text-sky-200'
                    : 'border-white/[0.08] bg-[#07090D]/80 text-[#CBD5E1] hover:border-sky-400/40 hover:text-sky-200'
                }`}
              >
                <span>{item.label}</span>
                <ArrowRight className="w-2.5 h-2.5 opacity-75" />
              </button>
            );
          })}
        </div>
      )}

      {/* Collapsible 1-Tap Creator Archetype Quick-Start Drawer */}
      {presetsOpen && (
        <div
          data-testid="dna-presets-strip"
          className="rounded-2xl bg-[#07090D] border border-sky-400/25 p-4 space-y-3.5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                <span>{t('workspace:dnaQuickStart.k1TapCreatorDnaArchetypes')}</span>
              </div>
              <p className="text-[11px] text-[#94A3B8]">{t('workspace:dnaQuickStart.calibratePositioningToneTabooWords')}</p>
            </div>

            <div
              role="group"
              aria-label={t('workspace:dnaQuickStart.presetApplyMode')}
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0D1117] border border-white/[0.08] self-start sm:self-auto shrink-0"
            >
              <button
                type="button"
                aria-pressed={applyMode === 'fill-missing'}
                onClick={() => setApplyMode('fill-missing')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                  applyMode === 'fill-missing'
                    ? 'bg-sky-500 text-[#090B0E] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >{t('workspace:dnaQuickStart.fillMissing')}</button>
              <button
                type="button"
                aria-pressed={applyMode === 'replace'}
                onClick={() => setApplyMode('replace')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                  applyMode === 'replace'
                    ? 'bg-sky-500 text-[#090B0E] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >{t('workspace:dnaQuickStart.replaceStrategy')}</button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {CREATOR_DNA_QUICK_PRESETS.map((preset) => {
              const justApplied = appliedPresetId === preset.id;
              return (
                <div
                  key={preset.id}
                  className="rounded-xl bg-[#0D1117] border border-white/[0.08] hover:border-sky-400/40 p-3 flex flex-col justify-between gap-3 transition-colors"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F8FAFC]">
                        {preset.label}
                      </span>
                      <span className="text-[10px] font-mono text-sky-300 shrink-0">
                        {preset.formatBadge}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                      {preset.tagline}
                    </p>
                  </div>

                  <button
                    type="button"
                    data-testid={`dna-apply-preset-${preset.id}`}
                    onClick={() => handleApply(preset.id)}
                    className={`w-full min-h-[36px] px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      justApplied
                        ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                        : 'bg-white/[0.05] hover:bg-sky-500 hover:text-[#090B0E] border border-white/[0.10] text-[#F8FAFC]'
                    }`}
                  >
                    {justApplied ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('workspace:dnaQuickStart.appliedSaveToLock')}</span>
                      </>
                    ) : (
                      <span>
                        {applyMode === 'fill-missing' ? t('workspace:auto.fillMissingFields') : t('workspace:auto.applyArchetype')}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
