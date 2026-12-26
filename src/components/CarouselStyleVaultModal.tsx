import React, { useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Type,
  Eye,
  Layers,
  X,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { parseJsonResponse } from '../utils/scriptUtils';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import {
  CarouselStyleReference,
  CarouselStyleReferenceRole,
  parseAccentTextSegments,
} from '../utils/carouselPhotoUtils';
import { compressPhotoForAi } from '../utils/carouselPhotoStorage';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { buildUnicodeSafeFontStack } from '../utils/visualI18nUtils.ts';

interface CarouselStyleVaultModalProps {
  isOpen: boolean;
  onClose: () => void;
  allReferences: CarouselStyleReference[];
  selectedFontRefId: string;
  selectedVisualRefId: string;
  onSelectFontRef: (id: string) => void;
  onSelectVisualRef: (id: string) => void;
  onApplyPresetToDeck: (ref: CarouselStyleReference, mode: 'both' | 'font' | 'visual') => void;
  onSaveStyleReference: (ref: CarouselStyleReference) => void;
  onDeleteStyleReference: (id: string) => void;
  ultraEcoMode: boolean;
}

interface PendingScreenshot {
  id: string;
  name: string;
  mimeType: string;
  data: string;
  previewUrl: string;
}

const ROLE_LABELS: Record<CarouselStyleReferenceRole, string> = {
  both: 'Font & Visual',
  font: 'Font Reference',
  visual: 'Visual Style',
};

export const CarouselStyleVaultModal: React.FC<CarouselStyleVaultModalProps> = ({
  isOpen,
  onClose,
  allReferences,
  selectedFontRefId,
  selectedVisualRefId,
  onSelectFontRef,
  onSelectVisualRef,
  onApplyPresetToDeck,
  onSaveStyleReference,
  onDeleteStyleReference,
  ultraEcoMode,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'library' | 'add'>('library');
  const [roleFilter, setRoleFilter] = useState<'all' | CarouselStyleReferenceRole>('all');

  // Add new reference form state
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<CarouselStyleReferenceRole>('both');
  const [sourceUrl, setSourceUrl] = useState('');
  const [creatorHandle, setCreatorHandle] = useState('');
  const [notes, setNotes] = useState('');
  const [screenshots, setScreenshots] = useState<PendingScreenshot[]>([]);
  const [isFetchingLink, setIsFetchingLink] = useState(false);
  const [linkStatus, setLinkStatus] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const filteredRefs = allReferences.filter((ref) => {
    if (roleFilter === 'all') return true;
    return ref.role === roleFilter || ref.role === 'both';
  });

  const handleFetchInstagramLink = async () => {
    setFormError(null);
    setLinkStatus(null);
    const trimmed = sourceUrl.trim();
    if (!trimmed) {
      setFormError('Paste an Instagram post or reel URL first (e.g. https://www.instagram.com/p/...).');
      return;
    }

    setIsFetchingLink(true);
    try {
      const res = await aiFetch('/api/carousels/fetch-ig-reference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await parseJsonResponse<{
        creatorHandle?: string;
        caption?: string;
        previewImage?: { mimeType: string; data: string } | null;
        message?: string;
        error?: string;
      }>(res);

      if (!res.ok) {
        throw new Error(data.error || 'Could not inspect this Instagram link.');
      }

      if (data.creatorHandle && !creatorHandle.trim()) {
        setCreatorHandle(data.creatorHandle);
      }
      if (data.caption && !notes.trim()) {
        setNotes(data.caption.slice(0, 800));
      }
      if (data.previewImage?.data) {
        const previewUrl = `data:${data.previewImage.mimeType};base64,${data.previewImage.data}`;
        setScreenshots((prev) => [
          {
            id: `ig-preview-${Date.now()}`,
            name: `${data.creatorHandle || 'instagram'}-preview.jpg`,
            mimeType: data.previewImage!.mimeType,
            data: data.previewImage!.data,
            previewUrl,
          },
          ...prev,
        ].slice(0, 4));
      }
      setLinkStatus(
        data.previewImage?.data
          ? `Fetched preview & metadata from ${data.creatorHandle || 'Instagram'}. You can add more slide screenshots or analyze now.`
          : data.message || 'Metadata fetched. Upload 1–4 screenshots for deeper font & layout extraction.'
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Instagram blocked preview fetching. Upload screenshots directly below instead.'
      );
    } finally {
      setIsFetchingLink(false);
    }
  };

  const handleUploadScreenshots = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFormError(null);
    const remaining = Math.max(0, 4 - screenshots.length);
    const picked = Array.from(files).slice(0, remaining);

    const loaded: PendingScreenshot[] = [];
    for (const file of picked) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const compressed = await compressPhotoForAi(file, 768, 0.8);
        loaded.push({
          id: `ss-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          mimeType: compressed.mimeType,
          data: compressed.data,
          previewUrl: `data:${compressed.mimeType};base64,${compressed.data}`,
        });
      } catch {
        setFormError(`Could not read ${file.name}.`);
      }
    }
    if (loaded.length > 0) {
      setScreenshots((prev) => [...prev, ...loaded].slice(0, 4));
    }
  };

  const handleAnalyzeAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (screenshots.length === 0 && notes.trim().length < 12 && !sourceUrl.trim()) {
      setFormError('Upload at least one screenshot, fetch an Instagram link, or describe the font/visual style you want saved.');
      return;
    }

    setIsAnalyzing(true);
    try {
      const res = await aiFetch('/api/carousels/analyze-style-ref', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customName: newName.trim(),
          role: newRole,
          creatorHandle: creatorHandle.trim(),
          sourceUrl: sourceUrl.trim(),
          notes: notes.trim(),
          images: screenshots.map((s) => ({ mimeType: s.mimeType, data: s.data })),
          ecoMode: ultraEcoMode,
        }),
      });
      const data = await parseJsonResponse<{ styleRef?: CarouselStyleReference; error?: string }>(res);
      if (!res.ok || !data.styleRef) {
        throw new Error(data.error || 'Could not extract style reference.');
      }

      const savedRef: CarouselStyleReference = {
        ...data.styleRef,
        id: data.styleRef.id || `csref-${Date.now()}`,
        isBuiltIn: false,
        createdAt: data.styleRef.createdAt || new Date().toISOString(),
      };

      onSaveStyleReference(savedRef);
      if (savedRef.role === 'font' || savedRef.role === 'both') {
        onSelectFontRef(savedRef.id);
      }
      if (savedRef.role === 'visual' || savedRef.role === 'both') {
        onSelectVisualRef(savedRef.id);
      }

      setNewName('');
      setSourceUrl('');
      setCreatorHandle('');
      setNotes('');
      setScreenshots([]);
      setLinkStatus(null);
      setActiveTab('library');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Reference analysis failed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="carousel-style-vault-modal" onForceClose={onClose} lockScroll>
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/75 backdrop-blur-sm p-4`}
      role="dialog"
      aria-modal="true"
      aria-label={t('visual:carouselStyleVault.creatorReferenceStyleVault')}
    >
      <div className="w-full max-w-5xl max-h-[88dvh] flex flex-col bg-[#0B1116] border border-[#22323D] rounded-lg overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#1A2830] bg-[#0D1418]">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">{t('visual:carouselStyleVault.fontAmpVisualReferenceMemory')}</p>
            <h2 className="font-display text-xl font-bold text-[#F1F5F6] mt-0.5">{t('visual:carouselStyleVault.creatorReferenceStyleVault')}</h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-[#24353F] bg-[#070B0E] p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  activeTab === 'library'
                    ? 'bg-[#17242C] text-[#F1F5F6] font-semibold'
                    : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                }`}
              >{t('visual:carouselStyleVault.vaultLibrary')}{allReferences.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('add')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  activeTab === 'add'
                    ? 'bg-[#38bdf8] text-[#070B0E] font-semibold'
                    : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />{t('visual:carouselStyleVault.addReference')}</button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('visual:carouselStyleVault.closeStyleVault')}
              className="p-2 text-[#8CA0AB] hover:text-[#F1F5F6] rounded-md hover:bg-[#131F26] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === 'library' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#9BB0BA] max-w-2xl">{t('visual:carouselStyleVault.mixAny')}<strong className="text-[#F1F5F6]">{t('visual:carouselStyleVault.fontReference')}</strong>{' '}{t('visual:carouselStyleVault.withAny')}{' '}
                  <strong className="text-[#F1F5F6]">{t('visual:carouselStyleVault.visualStyle')}</strong>{t('visual:carouselStyleVault.orLeaveBothOnAuto')}</p>
                <div className="inline-flex items-center gap-1 rounded-md border border-[#1E2E37] bg-[#080D11] p-0.5">
                  {(['all', 'both', 'font', 'visual'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setRoleFilter(f)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                        roleFilter === f
                          ? 'bg-[#17242C] text-[#F1F5F6]'
                          : 'text-[#7D939E] hover:text-[#D7E2E7]'
                      }`}
                    >
                      {f === 'all' ? t('visual:carouselTypography.all') : ROLE_LABELS[f]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredRefs.map((ref) => {
                  const isFontSelected = selectedFontRefId === ref.id;
                  const isVisualSelected = selectedVisualRefId === ref.id;
                  const sampleText =
                    ref.headlineTransform === 'uppercase'
                      ? 'BUILT IN *QUIET* HOURS'
                      : 'Stop waiting for *perfect* light';
                  const segments = parseAccentTextSegments(sampleText);

                  return (
                    <article
                      key={ref.id}
                      className={`flex flex-col justify-between bg-[#0E151B] border rounded-lg overflow-hidden transition-colors ${
                        isFontSelected || isVisualSelected
                          ? 'border-[#38bdf8]/70'
                          : 'border-[#1E2E37] hover:border-[#2C424E]'
                      }`}
                    >
                      {/* Live Typographic Specimen Swatch */}
                      <div
                        className="relative px-4 py-5 border-b border-[#1A2830]"
                        style={{
                          background: `linear-gradient(135deg, ${ref.defaultScrimColor} 0%, #15212A 100%)`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#8CA0AB] mb-2.5">
                          <span>
                            {ROLE_LABELS[ref.role]}
                            {ref.creatorHandle ? ` · ${ref.creatorHandle}` : ref.isBuiltIn ? t('visual:auto.curatedReference') : t('visual:auto.saved2')}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {[ref.primaryColor, ref.accentColor, ref.secondaryColor].map((hex, i) => (
                              <span
                                key={`${ref.id}-c-${i}`}
                                title={hex}
                                className="w-3 h-3 rounded-full border border-white/25 inline-block"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        </div>

                        <div
                          className="text-xl leading-tight"
                          style={{
                            textAlign: ref.defaultAlign,
                            color: ref.primaryColor,
                            fontFamily: buildUnicodeSafeFontStack(ref.headlineFont),
                            fontWeight: ref.headlineWeight,
                            letterSpacing: `${ref.headlineLetterSpacing}em`,
                            textShadow: `0 2px 12px rgba(0,0,0,${Math.min(0.85, ref.defaultShadowStrength)})`,
                          }}
                        >
                          {segments.map((seg, i) => (
                            <span
                              key={i}
                              style={
                                seg.accent
                                  ? {
                                      fontFamily: buildUnicodeSafeFontStack(ref.accentFont),
                                      color: ref.accentColor,
                                      fontWeight: 500,
                                      fontStyle:
                                        ref.accentFont === 'Playfair Display' ||
                                        ref.accentFont === 'Cormorant Garamond'
                                          ? 'italic'
                                          : 'normal',
                                    }
                                  : undefined
                              }
                            >
                              {seg.text}
                            </span>
                          ))}
                        </div>
                        <p
                          className="mt-1.5 text-xs truncate"
                          style={{
                            textAlign: ref.defaultAlign,
                            color: ref.secondaryColor,
                            fontFamily: buildUnicodeSafeFontStack(ref.bodyFont),
                          }}
                        >
                          {ref.tagline}
                        </p>
                      </div>

                      {/* Metadata & Actions */}
                      <div className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-[#F1F5F6]">{ref.name}</h3>
                            <p className="text-[11px] font-mono text-[#7D939E] mt-0.5">
                              {ref.headlineFont} · {ref.accentFont} · {ref.bodyFont}
                            </p>
                          </div>
                          {!ref.isBuiltIn && (
                            <button
                              type="button"
                              aria-label={t('visual:auto.deleteReference', { v1: ref.name })}
                              onClick={() => onDeleteStyleReference(ref.id)}
                              className="p-1.5 text-[#7D939E] hover:text-[#F87171] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <p className="text-xs text-[#9BB0BA] leading-relaxed line-clamp-2">
                          {ref.visualRules}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#18252D]">
                          <button
                            type="button"
                            onClick={() => {
                              onApplyPresetToDeck(ref, 'both');
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors cursor-pointer ${
                              isFontSelected && isVisualSelected
                                ? 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8]'
                                : 'bg-[#121D24] text-[#F1F5F6] border-[#24353F] hover:border-[#38bdf8]'
                            }`}
                          >
                            {isFontSelected && isVisualSelected ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Layers className="w-3 h-3" />
                            )}{t('visual:carouselStyleVault.applyBoth')}</button>

                          {(ref.role === 'font' || ref.role === 'both') && (
                            <button
                              type="button"
                              onClick={() => onApplyPresetToDeck(ref, 'font')}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                                isFontSelected && !isVisualSelected
                                  ? 'bg-[#2BB3C0]/20 text-[#2BB3C0] border-[#2BB3C0]'
                                  : 'bg-[#090F13] text-[#C6D4DB] border-[#1E2E37] hover:border-[#2BB3C0]'
                              }`}
                            >
                              <Type className="w-3 h-3" />{t('visual:carouselStyleVault.useFont')}</button>
                          )}

                          {(ref.role === 'visual' || ref.role === 'both') && (
                            <button
                              type="button"
                              onClick={() => onApplyPresetToDeck(ref, 'visual')}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                                isVisualSelected && !isFontSelected
                                  ? 'bg-[#2BB3C0]/20 text-[#2BB3C0] border-[#2BB3C0]'
                                  : 'bg-[#090F13] text-[#C6D4DB] border-[#1E2E37] hover:border-[#2BB3C0]'
                              }`}
                            >
                              <Eye className="w-3 h-3" />{t('visual:carouselStyleVault.useVisual')}</button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          ) : (
            <form onSubmit={handleAnalyzeAndSave} className="space-y-4 max-w-3xl">
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-[#A2B3BC]">{t('visual:carouselStyleVault.howShouldAiUseThis')}</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'both', title: 'Font & Visual Style', desc: 'Learn both font pairing & framing' },
                      { id: 'font', title: 'Font Reference Only', desc: 'Extract font pairing, weight & spacing' },
                      { id: 'visual', title: 'Visual Style Only', desc: 'Extract colors, scrim & placement mood' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewRole(opt.id)}
                      className={`p-3 text-left rounded-md border transition-colors cursor-pointer ${
                        newRole === opt.id
                          ? 'bg-[#122028] border-[#38bdf8]'
                          : 'bg-[#080D11] border-[#1E2E37] hover:border-[#2C424E]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#F1F5F6]">{opt.title}</div>
                      <div className="text-[11px] text-[#8CA0AB] mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="vault-ref-name" className="block text-xs font-semibold text-[#A2B3BC] mb-1">{t('visual:carouselStyleVault.referenceNameOptional')}</label>
                  <input
                    id="vault-ref-name"
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={t('visual:carouselStyleVault.eGMoodySerifDiary')}
                    className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#080D11] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
                <div>
                  <label htmlFor="vault-ref-handle" className="block text-xs font-semibold text-[#A2B3BC] mb-1">{t('visual:carouselStyleVault.creatorHandleOptional')}</label>
                  <input
                    id="vault-ref-handle"
                    type="text"
                    value={creatorHandle}
                    onChange={(e) => setCreatorHandle(e.target.value)}
                    placeholder={t('visual:carouselStyleVault.eGYourhandle')}
                    className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#080D11] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
              </div>

              {/* Instagram Link Fetch */}
              <div className="space-y-1.5">
                <label htmlFor="vault-ig-url" className="block text-xs font-semibold text-[#A2B3BC]">{t('visual:carouselStyleVault.instagramPostReelLinkOptional')}</label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="vault-ig-url"
                    type="url"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://www.instagram.com/p/..."
                    className="flex-1 px-3 py-2 text-sm text-[#F1F5F6] bg-[#080D11] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                  <button
                    type="button"
                    disabled={isFetchingLink}
                    onClick={() => void handleFetchInstagramLink()}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#E2EBEE] bg-[#121D24] hover:bg-[#192832] border border-[#24353F] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {isFetchingLink ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5 text-[#2BB3C0]" />
                    )}{t('visual:carouselStyleVault.fetchLinkPreview')}</button>
                </div>
                {linkStatus && <p className="text-[11px] text-[#7DE3ED]">{linkStatus}</p>}
              </div>

              {/* Screenshot Upload */}
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-[#A2B3BC]">{t('visual:carouselStyleVault.uploadReferenceScreenshotsUpTo')}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => void handleUploadScreenshots(e.target.files)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#E2EBEE] bg-[#121D24] hover:bg-[#192832] border border-[#24353F] rounded-md cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#38bdf8]" />{t('visual:carouselStyleVault.uploadScreenshots')}{screenshots.length}/4)
                  </button>
                  {screenshots.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setScreenshots([])}
                      className="text-xs text-[#8CA0AB] hover:text-[#F87171] cursor-pointer"
                    >{t('visual:carouselStyleVault.clearScreenshots')}</button>
                  )}
                </div>

                {screenshots.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {screenshots.map((img) => (
                      <div
                        key={img.id}
                        className="relative w-16 h-20 rounded border border-[#24353F] overflow-hidden bg-[#080D11]"
                      >
                        {img.previewUrl?.trim() ? (
                          <img src={img.previewUrl} alt={img.name} className="w-full h-full object-cover" />
                        ) : null}
                        <button
                          type="button"
                          aria-label={t('visual:auto.removeScreenshot', { v1: img.name })}
                          onClick={() => setScreenshots((prev) => prev.filter((x) => x.id !== img.id))}
                          className="absolute top-0.5 right-0.5 p-0.5 bg-black/75 text-white rounded cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Style notes / custom fonts / colors */}
              <div>
                <label htmlFor="vault-ref-notes" className="block text-xs font-semibold text-[#A2B3BC] mb-1">{t('visual:carouselStyleVault.fontCombinationsColorsOrNotes')}</label>
                <textarea
                  id="vault-ref-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('visual:carouselStyleVault.exampleBigCondensedUppercaseOswald')}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#080D11] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              {formError && (
                <p role="alert" className="text-xs text-[#FCA5A5]">
                  {formError}
                </p>
              )}

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {isAnalyzing ? t('visual:auto.analyzingReference') : t('visual:auto.analyzeSaveToStyleVault')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('library')}
                  className="px-3 py-2 text-xs text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                >{t('visual:carouselStyleVault.cancel')}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};
