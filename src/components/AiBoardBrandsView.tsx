import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  Globe,
  Loader2,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { BrandCustomDetail, BrandProfile, CopilotSelectedContext } from '../types/aiBoard';
import { DEFAULT_OTTERCREW_BRAND_ID } from '../data/aiBoardTemplates';
import { aiFetch } from '../utils/aiClientUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface AiBoardBrandsViewProps {
  brands: BrandProfile[];
  activeBrandId: string;
  ultraEcoMode: boolean;
  onSelectBrand: (brandId: string) => void;
  onSaveBrand: (brand: BrandProfile) => void;
  onDeleteBrand: (brandId: string) => void;
  onSelectCopilotContext?: (ctx: CopilotSelectedContext) => void;
}

const BRAND_COLORS = ['#38bdf8', '#2BB3C0', '#6366F1', '#10B981', '#EC4899', '#38bdf8'];

export const AiBoardBrandsView: React.FC<AiBoardBrandsViewProps> = ({
  brands,
  activeBrandId,
  ultraEcoMode,
  onSelectBrand,
  onSaveBrand,
  onDeleteBrand,
  onSelectCopilotContext,
}) => {
  useRequireNamespace('board');
  const { t: tUi } = useLanguage();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const jsonImportRef = useRef<HTMLInputElement | null>(null);
  const activeBrand = brands.find((b) => b.id === activeBrandId) || brands[0];
  const [editingId, setEditingId] = useState<string>(activeBrand?.id || DEFAULT_OTTERCREW_BRAND_ID);
  const [brandTab, setBrandTab] = useState<'card' | 'connections'>('card');

  const selectedBrand = brands.find((b) => b.id === editingId) || activeBrand;

  const [sampleInput, setSampleInput] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [analyzeSuccess, setAnalyzeSuccess] = useState<string | null>(null);

  // Conversational Improve with AI drawer
  const [showRefineBox, setShowRefineBox] = useState(false);
  const [refineInstruction, setRefineInstruction] = useState('');
  const [isRefining, setIsRefining] = useState(false);

  // Chips & Websites inputs
  const [newTraitChip, setNewTraitChip] = useState('');
  const [newWebsiteUrl, setNewWebsiteUrl] = useState('');

  // Create new brand form state
  const [creatingNew, setCreatingNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newHandle, setNewHandle] = useState('');
  const [newNiche, setNewNiche] = useState('');

  if (!selectedBrand) return null;

  const updateField = (patch: Partial<BrandProfile>) => {
    onSaveBrand({
      ...selectedBrand,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSetDefaultBrand = () => {
    brands.forEach((b) => {
      const nextDefault = b.id === selectedBrand.id;
      if (Boolean(b.isDefault) !== nextDefault) {
        onSaveBrand({ ...b, isDefault: nextDefault, updatedAt: new Date().toISOString() });
      }
    });
    onSelectBrand(selectedBrand.id);
    setAnalyzeSuccess(`${selectedBrand.name} set as default brand workspace.`);
  };

  const handleExportBrandJson = () => {
    const blob = new Blob([JSON.stringify(selectedBrand, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedBrand.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-voice-dna.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportBrandJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as Partial<BrandProfile>;
        if (!parsed.name) throw new Error('Invalid brand JSON.');
        const nowIso = new Date().toISOString();
        const imported: BrandProfile = {
          ...selectedBrand,
          ...parsed,
          id: `brand-${Date.now()}`,
          isDefault: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        onSaveBrand(imported);
        onSelectBrand(imported.id);
        setEditingId(imported.id);
        setAnalyzeSuccess(`Imported "${imported.name}" Brand Voice DNA.`);
      } catch (err) {
        setAnalyzeError(err instanceof Error ? err.message : 'Invalid Brand JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCreateBrand = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const nowIso = new Date().toISOString();
    const created: BrandProfile = {
      id: `brand-${Date.now()}`,
      name: clean,
      handle: newHandle.trim() || `@${clean.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      niche: newNiche.trim() || 'Personal Brand & High-Retention Content',
      toneChillHype: 42,
      toneFilteredUnhinged: 34,
      customDetails: [],
      connectedWebsites: [],
      avatarColor: BRAND_COLORS[brands.length % BRAND_COLORS.length],
      socialLinks: {
        instagram: '',
        youtube: '',
        tiktok: '',
        linkedin: '',
        facebook: '',
        x: '',
        website: '',
      },
      voiceSummary:
        'Clear, direct, audience-first storytelling voice. Add social links or sample scripts to analyze automatically.',
      toneAttributes: ['Direct', 'Authentic', 'Practical'],
      speakingStyle: 'Short punchy sentences with clear examples.',
      writingStyle: 'Punchy hook line, clean spacing, single clear CTA.',
      topPhrases: [],
      targetAudience: '',
      coreOffer: '',
      avoidRules: ['Avoid generic AI clichés and fluff intros.'],
      sampleScripts: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    onSaveBrand(created);
    onSelectBrand(created.id);
    setEditingId(created.id);
    setNewName('');
    setNewHandle('');
    setNewNiche('');
    setCreatingNew(false);
  };

  const handleUploadSampleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (text.trim()) {
        setSampleInput((prev) => `${prev ? `${prev}\n\n` : ''}${text.trim().slice(0, 6000)}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleAnalyzeVoiceDna = async () => {
    setAnalyzeError(null);
    setAnalyzeSuccess(null);
    setIsAnalyzing(true);
    try {
      const combinedSample = [sampleInput.trim(), ...(selectedBrand.sampleScripts || [])]
        .filter(Boolean)
        .join('\n\n---\n\n');

      const resp = await aiFetch('/api/board/voice-dna', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandName: selectedBrand.name,
          niche: selectedBrand.niche,
          socialLinks: selectedBrand.socialLinks,
          sampleText: combinedSample,
          ecoMode: ultraEcoMode,
        }),
      });
      const data = (await resp.json()) as {
        voiceDna?: {
          voiceSummary: string;
          toneAttributes: string[];
          speakingStyle: string;
          topPhrases: string[];
          targetAudience: string;
          coreOffer: string;
          avoidRules: string[];
        };
        error?: string;
      };
      if (!resp.ok || !data.voiceDna) {
        throw new Error(data.error || 'Voice DNA analysis failed.');
      }

      const nextSamples = sampleInput.trim()
        ? [sampleInput.trim().slice(0, 2200), ...(selectedBrand.sampleScripts || [])].slice(0, 5)
        : selectedBrand.sampleScripts;

      updateField({
        voiceSummary: data.voiceDna.voiceSummary || selectedBrand.voiceSummary,
        toneAttributes: data.voiceDna.toneAttributes || selectedBrand.toneAttributes,
        speakingStyle: data.voiceDna.speakingStyle || selectedBrand.speakingStyle,
        topPhrases: data.voiceDna.topPhrases || selectedBrand.topPhrases,
        targetAudience: data.voiceDna.targetAudience || selectedBrand.targetAudience,
        coreOffer: data.voiceDna.coreOffer || selectedBrand.coreOffer,
        avoidRules: data.voiceDna.avoidRules || selectedBrand.avoidRules,
        sampleScripts: nextSamples,
      });
      setSampleInput('');
      setAnalyzeSuccess(`Voice DNA updated for ${selectedBrand.name}.`);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Unable to analyze Voice DNA.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleRefineWithAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refineInstruction.trim() || isRefining) return;
    setAnalyzeError(null);
    setAnalyzeSuccess(null);
    setIsRefining(true);
    try {
      const resp = await aiFetch('/api/agent/brand-refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction: refineInstruction.trim(),
          currentBrand: selectedBrand,
          referenceNotes: sampleInput.trim(),
        }),
      });
      const data = (await resp.json()) as {
        refined?: Partial<BrandProfile>;
        error?: string;
      };
      if (!resp.ok || !data.refined) {
        throw new Error(data.error || 'Brand refine failed.');
      }
      updateField({
        ...(data.refined.voiceSummary ? { voiceSummary: data.refined.voiceSummary } : {}),
        ...(data.refined.speakingStyle ? { speakingStyle: data.refined.speakingStyle } : {}),
        ...(data.refined.writingStyle ? { writingStyle: data.refined.writingStyle } : {}),
        ...(data.refined.brandSummary ? { brandSummary: data.refined.brandSummary } : {}),
        ...(typeof data.refined.toneChillHype === 'number'
          ? { toneChillHype: data.refined.toneChillHype }
          : {}),
        ...(typeof data.refined.toneFilteredUnhinged === 'number'
          ? { toneFilteredUnhinged: data.refined.toneFilteredUnhinged }
          : {}),
        ...(Array.isArray(data.refined.toneAttributes)
          ? { toneAttributes: data.refined.toneAttributes }
          : {}),
        ...(Array.isArray(data.refined.topPhrases) ? { topPhrases: data.refined.topPhrases } : {}),
        ...(Array.isArray(data.refined.contentPillars)
          ? { contentPillars: data.refined.contentPillars }
          : {}),
      });
      setRefineInstruction('');
      setShowRefineBox(false);
      setAnalyzeSuccess(`Refined ${selectedBrand.name} with YouTuMax AI.`);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Failed to refine Brand.');
    } finally {
      setIsRefining(false);
    }
  };

  const addCustomDetailRow = () => {
    const next: BrandCustomDetail = {
      id: `detail-${Date.now()}`,
      label: '',
      value: '',
    };
    updateField({ customDetails: [...(selectedBrand.customDetails || []), next] });
  };

  const removeCustomDetailRow = (detailId: string) => {
    updateField({
      customDetails: (selectedBrand.customDetails || []).filter((d) => d.id !== detailId),
    });
  };

  const chillHype = typeof selectedBrand.toneChillHype === 'number' ? selectedBrand.toneChillHype : 40;
  const filteredUnhinged =
    typeof selectedBrand.toneFilteredUnhinged === 'number'
      ? selectedBrand.toneFilteredUnhinged
      : 35;

  return (
    <div
      data-testid="ai-board-brands-view"
      className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 pb-20 lg:pb-8"
      style={{ backgroundColor: 'var(--ab-canvas-bg)', color: 'var(--ab-text)' }}
    >
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">{tUi('board:brands.brandsVoiceDna')}{' '}</h1>
            <p className="text-xs sm:text-sm text-[var(--ab-muted)] mt-0.5">{tUi('board:brands.dialInToneAxesSocialConnections')}{' '}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={jsonImportRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={handleImportBrandJson}
            />
            <button
              type="button"
              onClick={() => jsonImportRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--ab-border)] text-xs font-medium hover:border-[var(--ab-accent)] cursor-pointer"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <Upload className="w-3.5 h-3.5" />{' '}{tUi('board:brands.importJson')}{' '}</button>
            <button
              type="button"
              onClick={handleExportBrandJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--ab-border)] text-xs font-medium hover:border-[var(--ab-accent)] cursor-pointer"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <Download className="w-3.5 h-3.5" />{' '}{tUi('board:brands.exportJson')}{' '}</button>
            <button
              type="button"
              onClick={() => setCreatingNew((v) => !v)}
              className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              style={{ backgroundColor: 'var(--ab-accent)' }}
            >
              <Plus className="w-4 h-4" />{' '}{tUi('board:brands.newBrand')}{' '}</button>
          </div>
        </div>

        {/* New Brand Form */}
        {creatingNew && (
          <form
            onSubmit={handleCreateBrand}
            className="rounded-2xl border border-[var(--ab-border)] p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <div>
              <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.brandName')}</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={tUi('board:brands.eGClientStudio')}
                className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs focus:outline-none focus:border-[var(--ab-accent)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.handle')}</label>
              <input
                value={newHandle}
                onChange={(e) => setNewHandle(e.target.value)}
                placeholder="@handle"
                className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs focus:outline-none focus:border-[var(--ab-accent)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.niche')}</label>
              <input
                value={newNiche}
                onChange={(e) => setNewNiche(e.target.value)}
                placeholder={tUi('board:brands.eGFitnessSaasTravel')}
                className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs focus:outline-none focus:border-[var(--ab-accent)]"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--ab-accent)' }}
              >{tUi('board:brands.createBrand')}{' '}</button>
              <button
                type="button"
                onClick={() => setCreatingNew(false)}
                className="px-3 py-2 rounded-xl border border-[var(--ab-border)] text-xs text-[var(--ab-muted)] cursor-pointer"
              >{tUi('board:brands.cancel')}{' '}</button>
            </div>
          </form>
        )}

        {/* Brand Selector Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {brands.map((b) => {
              const isSelected = b.id === selectedBrand.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setEditingId(b.id);
                    onSelectBrand(b.id);
                    onSelectCopilotContext?.({
                      kind: 'board-card',
                      id: b.id,
                      title: b.name,
                      subtitle: `${b.handle} · ${b.niche}`,
                      snippet: b.voiceSummary,
                    });
                  }}
                  className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[var(--ab-accent)] bg-[var(--ab-accent-soft)]'
                      : 'border-[var(--ab-border)] hover:border-[var(--ab-accent)]/60'
                  }`}
                  style={!isSelected ? { backgroundColor: 'var(--ab-surface)' } : undefined}
                >
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold text-white shrink-0"
                    style={{ backgroundColor: b.avatarColor }}
                  >
                    {b.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <span>{b.name}</span>
                      {b.isDefault && <Star className="w-3 h-3 fill-sky-400 text-sky-400" />}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--ab-muted)]">{b.handle}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSetDefaultBrand}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--ab-border)] text-xs font-semibold hover:border-sky-400 cursor-pointer"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <Check className="w-3.5 h-3.5 text-sky-400" />
              {selectedBrand.isDefault ? tUi('board:auto.defaultBrand') : tUi('board:auto.setAsDefault')}
            </button>
            <button
              type="button"
              onClick={() => setShowRefineBox((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />{' '}{tUi('board:brands.improveWithAi')}{' '}</button>
            {selectedBrand.id !== DEFAULT_OTTERCREW_BRAND_ID && (
              <button
                type="button"
                aria-label={tUi('board:auto.deleteBrand', { v1: selectedBrand.name })}
                onClick={() => onDeleteBrand(selectedBrand.id)}
                className="p-2 rounded-xl border border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Conversational "Improve with AI" Box */}
        {showRefineBox && (
          <form
            onSubmit={handleRefineWithAi}
            className="rounded-2xl border border-cyan-500/40 p-4 space-y-2.5"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />{tUi('board:brands.conversationalBrandEditorYoutumaxAi')}{' '}</div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--ab-border)] text-[11px] text-[var(--ab-muted)] hover:text-cyan-300 cursor-pointer"
              >
                <Upload className="w-3 h-3" />{' '}{tUi('board:brands.attachReferenceDocTxtMd')}{' '}</button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                'Make tone sharper, cinematic & less corporate',
                'Dial up founder authority + contrarian hooks',
                'Tighten sentences for fast 40s Reels & Shorts',
              ].map((pill) => (
                <button
                  key={pill}
                  type="button"
                  onClick={() => setRefineInstruction(pill)}
                  className="px-2.5 py-1 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] hover:border-cyan-400/60 text-[11px] text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                >
                  + {pill}
                </button>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={refineInstruction}
                onChange={(e) => setRefineInstruction(e.target.value)}
                placeholder={tUi('board:brands.eGMakeTheToneSharper')}
                className="flex-1 px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={isRefining || !refineInstruction.trim()}
                className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
              >
                {isRefining ? 'Refining...' : tUi('board:auto.applyRefinement')}
              </button>
            </div>
          </form>
        )}

        {/* Sub-Tabs: Brand Card vs Connections */}
        <div
          className="inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--ab-border)]"
          style={{ backgroundColor: 'var(--ab-surface)' }}
        >
          {(
            [
              ['card', 'Brand Card'],
              ['connections', 'Connections'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setBrandTab(id)}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                brandTab === id ? 'text-white' : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
              }`}
              style={brandTab === id ? { backgroundColor: 'var(--ab-accent)' } : undefined}
            >
              {label}
            </button>
          ))}
        </div>

        {analyzeError && (
          <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-3.5 py-2.5">
            {analyzeError}
          </div>
        )}
        {analyzeSuccess && (
          <div className="text-xs text-emerald-500 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3.5 py-2.5">
            {analyzeSuccess}
          </div>
        )}

        {brandTab === 'card' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Column: Identity, Tone Sliders, Keywords/Traits */}
            <section
              className="lg:col-span-5 rounded-2xl border border-[var(--ab-border)] p-5 space-y-4"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.brandName')}{' '}</label>
                  <input
                    value={selectedBrand.name}
                    onChange={(e) => updateField({ name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.rolePositioning')}{' '}</label>
                  <input
                    value={selectedBrand.roleTitle || ''}
                    onChange={(e) => updateField({ roleTitle: e.target.value })}
                    placeholder={tUi('board:brands.eGFitnessCoachMathEducator')}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.niche')}{' '}</label>
                <input
                  value={selectedBrand.niche}
                  onChange={(e) => updateField({ niche: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                />
              </div>

              {/* Dual Continuous Personality Sliders */}
              <div className="rounded-xl border border-[var(--ab-border)] p-3.5 space-y-3 bg-[var(--ab-surface-subtle)]">
                <div className="text-[11px] font-mono uppercase tracking-wider text-sky-400">{tUi('board:brands.tonePersonalitySliders')}{' '}</div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span>{tUi('board:brands.chill')}</span>
                    <span className="font-mono tabular-nums text-[var(--ab-accent)]">
                      {chillHype}/100
                    </span>
                    <span>{tUi('board:brands.hype')}</span>
                  </div>
                  <input
                    type="range"
                    aria-label={tUi('board:brands.chillToHypeSlider')}
                    min={0}
                    max={100}
                    value={chillHype}
                    onChange={(e) => updateField({ toneChillHype: Number(e.target.value) })}
                    className="w-full accent-[#38bdf8] cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span>{tUi('board:brands.filtered')}</span>
                    <span className="font-mono tabular-nums text-cyan-400">
                      {filteredUnhinged}/100
                    </span>
                    <span>{tUi('board:brands.unhinged')}</span>
                  </div>
                  <input
                    type="range"
                    aria-label={tUi('board:brands.filteredToUnhingedSlider')}
                    min={0}
                    max={100}
                    value={filteredUnhinged}
                    onChange={(e) =>
                      updateField({ toneFilteredUnhinged: Number(e.target.value) })
                    }
                    className="w-full accent-[#2BB3C0] cursor-pointer"
                  />
                </div>
              </div>

              {/* Keywords / Tone Traits Chip Editor */}
              <div className="space-y-2">
                <label className="block text-[11px] font-medium text-[var(--ab-muted)]">{tUi('board:brands.keywordsToneTraits')}{' '}</label>
                <div className="flex flex-wrap gap-1.5">
                  {(selectedBrand.toneAttributes || []).map((trait) => (
                    <span
                      key={trait}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                    >
                      {trait}
                      <button
                        type="button"
                        aria-label={tUi('board:auto.removeTrait', { v1: trait })}
                        onClick={() =>
                          updateField({
                            toneAttributes: (selectedBrand.toneAttributes || []).filter(
                              (t) => t !== trait
                            ),
                          })
                        }
                        className="text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input
                    value={newTraitChip}
                    onChange={(e) => setNewTraitChip(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newTraitChip.trim()) {
                        e.preventDefault();
                        updateField({
                          toneAttributes: Array.from(
                            new Set([...(selectedBrand.toneAttributes || []), newTraitChip.trim()])
                          ),
                        });
                        setNewTraitChip('');
                      }
                    }}
                    placeholder={tUi('board:brands.addTraitEnter')}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newTraitChip.trim()) return;
                      updateField({
                        toneAttributes: Array.from(
                          new Set([...(selectedBrand.toneAttributes || []), newTraitChip.trim()])
                        ),
                      });
                      setNewTraitChip('');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[var(--ab-border)] text-xs font-semibold cursor-pointer"
                  >{tUi('board:brands.add')}{' '}</button>
                </div>
              </div>

              {/* Custom Details List (+ Add Detail with Trash on EVERY row including blanks) */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-[var(--ab-muted)]">{tUi('board:brands.customBrandDetails')}{' '}</label>
                  <button
                    type="button"
                    onClick={addCustomDetailRow}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ab-accent)] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />{' '}{tUi('board:brands.addDetail')}{' '}</button>
                </div>
                {(selectedBrand.customDetails || []).length === 0 ? (
                  <p className="text-[11px] text-[var(--ab-muted)]">{tUi('board:brands.addCustomRulesCameraSpecsPricing')}{' '}</p>
                ) : (
                  <div className="space-y-2">
                    {(selectedBrand.customDetails || []).map((row) => (
                      <div key={row.id} className="flex items-start gap-1.5">
                        <input
                          value={row.label}
                          onChange={(e) =>
                            updateField({
                              customDetails: (selectedBrand.customDetails || []).map((d) =>
                                d.id === row.id ? { ...d, label: e.target.value } : d
                              ),
                            })
                          }
                          placeholder={tUi('board:brands.detailTitle')}
                          className="w-1/3 px-2.5 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                        />
                        <input
                          value={row.value}
                          onChange={(e) =>
                            updateField({
                              customDetails: (selectedBrand.customDetails || []).map((d) =>
                                d.id === row.id ? { ...d, value: e.target.value } : d
                              ),
                            })
                          }
                          placeholder={tUi('board:brands.detailValue')}
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                        />
                        <button
                          type="button"
                          aria-label={tUi('board:brands.deleteCustomDetailRow')}
                          onClick={() => removeCustomDetailRow(row.id)}
                          className="p-1.5 rounded-lg border border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-red-400 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Right Column: Structured Voice DNA Cards */}
            <section
              className="lg:col-span-7 rounded-2xl border border-[var(--ab-border)] p-5 space-y-4"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <div>
                <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.voiceBrandSummary')}{' '}</label>
                <AutoResizeTextarea
                  minHeight={68}
                  maxHeight={260}
                  rows={3}
                  value={selectedBrand.voiceSummary}
                  onChange={(e) => updateField({ voiceSummary: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.businessOverview')}{' '}</label>
                  <AutoResizeTextarea
                    minHeight={56}
                    maxHeight={220}
                    rows={2}
                    value={selectedBrand.businessSummary || ''}
                    onChange={(e) => updateField({ businessSummary: e.target.value })}
                    placeholder={tUi('board:brands.whatYourBusinessBuildsAndSells')}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs leading-relaxed"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.coreOfferBrandPromise')}{' '}</label>
                  <AutoResizeTextarea
                    minHeight={56}
                    maxHeight={220}
                    rows={2}
                    value={selectedBrand.coreOffer}
                    onChange={(e) => updateField({ coreOffer: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs leading-relaxed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.speakingStyle')}{' '}</label>
                  <AutoResizeTextarea
                    minHeight={68}
                    maxHeight={240}
                    rows={3}
                    value={selectedBrand.speakingStyle}
                    onChange={(e) => updateField({ speakingStyle: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs leading-relaxed"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.writingStyle')}{' '}</label>
                  <AutoResizeTextarea
                    minHeight={68}
                    maxHeight={240}
                    rows={3}
                    value={selectedBrand.writingStyle || ''}
                    onChange={(e) => updateField({ writingStyle: e.target.value })}
                    placeholder={tUi('board:brands.shortParagraphsPunchyTransitionsCleanFormatting')}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs leading-relaxed"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.targetAudience')}{' '}</label>
                <AutoResizeTextarea
                  minHeight={36}
                  maxHeight={140}
                  rows={1}
                  value={selectedBrand.targetAudience}
                  onChange={(e) => updateField({ targetAudience: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.topPhrasesOnePerLine')}{' '}</label>
                  <AutoResizeTextarea
                    minHeight={88}
                    maxHeight={260}
                    rows={4}
                    value={(selectedBrand.topPhrases || []).join('\n')}
                    onChange={(e) =>
                      updateField({
                        topPhrases: e.target.value
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs leading-relaxed"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{tUi('board:brands.strictAvoidRulesOnePerLine')}{' '}</label>
                  <AutoResizeTextarea
                    minHeight={88}
                    maxHeight={260}
                    rows={4}
                    value={(selectedBrand.avoidRules || []).join('\n')}
                    onChange={(e) =>
                      updateField({
                        avoidRules: e.target.value
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs leading-relaxed"
                  />
                </div>
              </div>
            </section>
          </div>
        ) : (
          /* CONNECTIONS TAB */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section
              className="lg:col-span-6 rounded-2xl border border-[var(--ab-border)] p-5 space-y-3"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <h2 className="text-sm font-semibold">{tUi('board:brands.connectedSocialAccounts')}</h2>
              <div className="space-y-2.5">
                {(
                  [
                    ['instagram', 'Instagram URL', 'https://instagram.com/mr'],
                    ['youtube', 'YouTube URL', 'https://youtube.com/@mr'],
                    ['tiktok', 'TikTok URL', 'https://tiktok.com/@mr'],
                    ['linkedin', 'LinkedIn URL', 'https://linkedin.com/in/...'],
                    ['facebook', 'Facebook Page URL', 'https://facebook.com/...'],
                    ['x', 'X / Twitter URL', 'https://x.com/...'],
                    ['website', 'Primary Website URL', 'https://mr.studio'],
                  ] as const
                ).map(([field, label, placeholder]) => (
                  <div key={field}>
                    <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">
                      {label}
                    </label>
                    <div className="relative">
                      <Globe className="w-3.5 h-3.5 text-[var(--ab-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={selectedBrand.socialLinks[field] || ''}
                        onChange={(e) =>
                          updateField({
                            socialLinks: {
                              ...selectedBrand.socialLinks,
                              [field]: e.target.value,
                            },
                          })
                        }
                        placeholder={placeholder}
                        className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section
              className="lg:col-span-6 rounded-2xl border border-[var(--ab-border)] p-5 space-y-4"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <div>
                <h2 className="text-sm font-semibold">{tUi('board:brands.connectedWebsitesTrainingScripts')}</h2>
                <p className="text-xs text-[var(--ab-muted)] mt-0.5">{tUi('board:brands.attachMultipleSalesPagesHelpDocs')}{' '}</p>
              </div>

              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    value={newWebsiteUrl}
                    onChange={(e) => setNewWebsiteUrl(e.target.value)}
                    placeholder="https://example.com/about"
                    className="flex-1 px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newWebsiteUrl.trim()) return;
                      updateField({
                        connectedWebsites: [
                          ...(selectedBrand.connectedWebsites || []),
                          newWebsiteUrl.trim(),
                        ],
                      });
                      setNewWebsiteUrl('');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[var(--ab-accent)] text-white text-xs font-semibold cursor-pointer"
                  >{tUi('board:brands.addWebsite')}{' '}</button>
                </div>

                {(selectedBrand.connectedWebsites || []).map((site, idx) => (
                  <div
                    key={`${site}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                  >
                    <span className="truncate font-mono">{site}</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateField({
                          connectedWebsites: (selectedBrand.connectedWebsites || []).filter(
                            (_, i) => i !== idx
                          ),
                        })
                      }
                      className="text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-[var(--ab-muted)]">{tUi('board:brands.winningScriptsTranscriptsOrDocs')}{' '}</label>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--ab-accent)] hover:underline cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />{' '}{tUi('board:brands.attachTxtMd')}{' '}</button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".txt,.md,.srt"
                    className="hidden"
                    onChange={handleUploadSampleFile}
                  />
                </div>
                <AutoResizeTextarea
                  minHeight={96}
                  maxHeight={320}
                  rows={4}
                  value={sampleInput}
                  onChange={(e) => setSampleInput(e.target.value)}
                  placeholder={tUi('board:brands.pasteWinningScriptsOrSpeakingTranscripts')}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs leading-relaxed"
                />
              </div>

              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => void handleAnalyzeVoiceDna()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--ab-accent)' }}
              >
                {isAnalyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {isAnalyzing
                  ? tUi('board:auto.analyzingConnectedLinksVoiceDna')
                  : tUi('board:auto.refreshAnalyzeVoiceDna', { v1: selectedBrand.name })}
              </button>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
