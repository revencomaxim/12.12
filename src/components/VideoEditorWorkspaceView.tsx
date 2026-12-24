import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  FileText,
  Link2,
  Scissors,
  Sparkles,
  X,
} from 'lucide-react';
import type { ScriptBlueprint } from '../types/script';
import type { VisualKitSummary } from './visual-studio/types';
import {
  ScriptRoughCutEditor,
  type RoughCutLiveEditorState,
} from './ScriptRoughCutEditor';
import { MobileSheet } from './layout/MobileSheet';
import { updateLiveWorkspaceState } from '../utils/ecosystemBus';
import { isScriptArchived } from '../utils/scriptArchiveUtils';

export interface VideoEditorWorkspaceViewProps {
  scripts: ScriptBlueprint[];
  linkedScriptId: string | null;
  onSelectLinkedScriptId: (scriptId: string | null) => void;
  visualKit?: VisualKitSummary | null;
  onUpdateScript?: (script: ScriptBlueprint) => void;
  onOpenScriptInStudio?: (scriptId: string) => void;
}

export const VideoEditorWorkspaceView: React.FC<VideoEditorWorkspaceViewProps> = ({
  scripts,
  linkedScriptId,
  onSelectLinkedScriptId,
  visualKit = null,
  onUpdateScript,
  onOpenScriptInStudio,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  const [editorStats, setEditorStats] = useState<RoughCutLiveEditorState>({
    clipCount: 0,
    cutCount: 0,
    savedSec: 0,
    missingBeats: [],
  });
  const desktopDropdownRef = useRef<HTMLDivElement | null>(null);

  const linkableScripts = useMemo(
    () => scripts.filter((s) => !isScriptArchived(s)),
    [scripts]
  );

  const linkedScript = useMemo(() => {
    if (!linkedScriptId) return null;
    return scripts.find((s) => s.id === linkedScriptId) || null;
  }, [scripts, linkedScriptId]);

  const handleEditorStateChange = useCallback((next: RoughCutLiveEditorState) => {
    setEditorStats((prev) => {
      if (
        prev.clipCount === next.clipCount &&
        prev.cutCount === next.cutCount &&
        prev.savedSec === next.savedSec &&
        prev.missingBeats.length === next.missingBeats.length &&
        prev.missingBeats.every((b, i) => b === next.missingBeats[i])
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  // Close desktop dropdown on outside click or Escape
  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (
        desktopDropdownRef.current &&
        ev.target instanceof Node &&
        !desktopDropdownRef.current.contains(ev.target)
      ) {
        setPickerOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPickerOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pickerOpen]);

  // Keep Brain V2 liveSurfaceContext synced with compact Video Editor state (<= 350 token budget)
  useEffect(() => {
    updateLiveWorkspaceState({
      activePage: 'video-editor',
      activeSurface: 'video-editor',
      activeScriptId: linkedScript?.id ?? null,
      videoEditorState: {
        linkedScriptTitle: linkedScript?.title || null,
        clipCount: editorStats.clipCount,
        cutCount: editorStats.cutCount,
        savedSec: editorStats.savedSec,
        missingBeats: editorStats.missingBeats,
      },
    });
  }, [
    linkedScript?.id,
    linkedScript?.title,
    editorStats.clipCount,
    editorStats.cutCount,
    editorStats.savedSec,
    editorStats.missingBeats,
  ]);

  // Clear compact videoEditorState when leaving Video Editor
  useEffect(() => {
    return () => {
      updateLiveWorkspaceState({ videoEditorState: null });
    };
  }, []);

  const handleChooseScript = (scriptId: string | null) => {
    onSelectLinkedScriptId(scriptId);
    setPickerOpen(false);
    setMobilePickerOpen(false);
  };

  const renderScriptOptionsList = (isMobile: boolean) => (
    <div className="space-y-1.5">
      <button
        type="button"
        data-testid={
          isMobile
            ? 'mobile-video-editor-option-freeform'
            : 'desktop-video-editor-option-freeform'
        }
        onClick={() => handleChooseScript(null)}
        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
          isMobile ? 'min-h-[48px]' : 'min-h-[40px]'
        } ${
          !linkedScript
            ? 'bg-[#191a1f] border border-[#7c3aed]/55 text-[#f7f8f8]'
            : 'bg-[#111215] border border-white/[0.09] hover:border-white/[0.16] text-[#d0d6e0]'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="text-xs sm:text-[13px] font-semibold truncate">
            {t('studio:videoEditor.freeformNoScript')}
          </div>
          <div className="text-[11px] text-[#8a8f98] truncate">
            {t('studio:videoEditor.dropClipsCutDeadAirCaptions')}
          </div>
        </div>
        {!linkedScript && <Check className="w-4 h-4 text-[#22c55e] shrink-0" />}
      </button>

      {linkableScripts.length > 0 && (
        <div className="pt-1.5 pb-0.5 px-1 text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">
          {t('studio:videoEditor.savedScripts')}{linkableScripts.length})
        </div>
      )}

      <div className={isMobile ? 'space-y-1.5' : 'max-h-[280px] overflow-y-auto space-y-1 pr-0.5'}>
        {linkableScripts.map((s) => {
          const isSelected = linkedScript?.id === s.id;
          const beatCount = Array.isArray(s.timeline) ? s.timeline.length : 0;
          return (
            <button
              key={s.id}
              type="button"
              data-testid={`video-editor-script-option-${s.id}`}
              onClick={() => handleChooseScript(s.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                isMobile ? 'min-h-[48px]' : 'min-h-[40px]'
              } ${
                isSelected
                  ? 'bg-[#191a1f] border border-[#7c3aed]/55 text-[#f7f8f8]'
                  : 'bg-[#111215] border border-white/[0.09] hover:border-white/[0.16] text-[#d0d6e0]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-[13px] font-medium truncate">
                  {s.title || t('studio:common.untitledScript')}
                </div>
                <div className="text-[11px] text-[#8a8f98] font-mono tabular-nums">
                  {t('studio:plurals.beatCount', { count: beatCount })}
                  {s.roughCutEdl ? t('studio:auto.savedEdl') : ''}
                </div>
              </div>
              {isSelected && <Check className="w-4 h-4 text-[#22c55e] shrink-0" />}
            </button>
          );
        })}

        {linkableScripts.length === 0 && (
          <div className="px-3 py-3 text-xs text-[#8a8f98] text-center bg-[#08090a] rounded-lg border border-white/[0.09]">
            {t('studio:videoEditor.noSavedScriptsYetFreeformMode')}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      data-testid="video-editor-workspace"
      className="w-full max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-6 pt-2.5 pb-24 sm:py-4 md:pb-8 space-y-3 sm:space-y-4 min-w-0 overflow-x-clip"
    >
      {/* Compact, distraction-free Dark Studio Workspace Header */}
      <header
        data-testid="video-editor-header"
        className="rounded-xl bg-[#111215] border border-white/[0.09] px-3 py-2 sm:px-4 sm:py-3 flex flex-col gap-2 min-w-0"
      >
        <div className="flex items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="hidden md:flex w-9 h-9 rounded-lg bg-[#191a1f] border border-white/[0.09] items-center justify-center text-[#f7f8f8] shrink-0">
              <Scissors className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="hidden md:block font-display text-lg font-semibold text-[#f7f8f8] tracking-tight truncate">
                {t('studio:videoEditor.videoEditor')}
              </h1>
              <p className="hidden md:block text-xs text-[#8a8f98] truncate">
                {t('studio:videoEditor.localRoughCutVoicePolishCaptions')}
              </p>
              <div className="flex md:hidden items-center gap-1.5 min-w-0">
                <Scissors className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" aria-hidden="true" />
                <span className="text-xs font-medium text-[#d0d6e0] truncate">
                  {linkedScript ? t('studio:auto.scriptLinkedCut') : t('studio:auto.freeformCut')}
                </span>
              </div>
            </div>
          </div>

          {/* Right Action: Link Script (Optional) */}
          <div className="flex items-center gap-2 shrink-0">
            {linkedScript && (
              <div
                data-testid="video-editor-linked-script-badge"
                className="hidden md:flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded-lg bg-[#191a1f] border border-[#7c3aed]/40 max-w-[340px] min-w-0"
              >
                <Link2 className="w-3.5 h-3.5 text-[#c4b5fd] shrink-0" aria-hidden="true" />
                <span className="text-xs font-medium text-[#f7f8f8] truncate">
                  {linkedScript.title || t('studio:common.untitledScript')}
                </span>
                {onOpenScriptInStudio && (
                  <button
                    type="button"
                    data-testid="video-editor-open-linked-script-btn"
                    onClick={() => onOpenScriptInStudio(linkedScript.id)}
                    title={t('studio:videoEditor.openLinkedScriptInScriptStudio')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#f7f8f8] bg-[#08090a] hover:bg-[#111215] rounded border border-white/[0.1] cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                    <span>{t('studio:videoEditor.script')}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="video-editor-clear-script-btn"
                  onClick={() => handleChooseScript(null)}
                  aria-label={t('studio:videoEditor.unlinkScriptAndSwitchToFreeform')}
                  className="inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 text-[11px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] bg-[#08090a] hover:bg-[#111215] rounded cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                  <span>{t('studio:videoEditor.clear')}</span>
                </button>
              </div>
            )}

            {/* Desktop Dropdown Trigger (>= md) */}
            <div ref={desktopDropdownRef} className="relative hidden md:block shrink-0">
              <button
                type="button"
                data-testid="video-editor-link-script-trigger"
                aria-expanded={pickerOpen}
                aria-haspopup="listbox"
                onClick={() => setPickerOpen((prev) => !prev)}
                className="inline-flex items-center gap-2 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#191a1f] hover:border-white/[0.16] border border-white/[0.09] text-xs font-semibold text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
                <span>{linkedScript ? t('studio:auto.switchScript') : t('studio:auto.linkScript')}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#8a8f98] transition-transform ${
                    pickerOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {pickerOpen && (
                <div
                  role="listbox"
                  aria-label={t('studio:videoEditor.linkAScriptToVideoEditor')}
                  data-testid="video-editor-link-script-menu"
                  className="absolute right-0 mt-1.5 w-[340px] rounded-xl bg-[#111215] border border-white/[0.12] shadow-2xl p-2.5 z-50"
                >
                  <div className="flex items-center justify-between px-1 pb-2 mb-1.5 border-b border-white/[0.08]">
                    <span className="text-[11px] font-semibold text-[#f7f8f8]">
                      {t('studio:videoEditor.scriptAlignmentBeatMatching')}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#c4b5fd]">
                      <Sparkles className="w-3 h-3" aria-hidden="true" />
                      {t('studio:videoEditor.optional')}
                    </span>
                  </div>
                  {renderScriptOptionsList(false)}
                </div>
              )}
            </div>

            {/* Mobile Sheet Trigger (< md, >= 44px touch target) */}
            <button
              type="button"
              data-testid="mobile-video-editor-link-script-btn"
              onClick={() => setMobilePickerOpen(true)}
              className="md:hidden inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg bg-[#191a1f] border border-white/[0.09] text-xs font-semibold text-[#f7f8f8] cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
              <span>{linkedScript ? t('studio:auto.switch') : t('studio:auto.linkScript')}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Mobile Linked Script Strip (shown only when a script is actively linked) */}
        {linkedScript && (
          <div
            data-testid="mobile-video-editor-linked-script-badge"
            className="md:hidden flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#191a1f] border border-[#7c3aed]/40 min-w-0"
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <Link2 className="w-3.5 h-3.5 text-[#c4b5fd] shrink-0" aria-hidden="true" />
              <span className="text-xs font-medium text-[#f7f8f8] truncate">
                {linkedScript.title || t('studio:common.untitledScript')}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenScriptInStudio && (
                <button
                  type="button"
                  onClick={() => onOpenScriptInStudio(linkedScript.id)}
                  className="inline-flex items-center gap-1 min-h-[36px] px-2.5 text-[11px] font-semibold text-[#f7f8f8] bg-[#08090a] rounded border border-white/[0.1] cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                  <span>{t('studio:videoEditor.script')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleChooseScript(null)}
                aria-label={t('studio:videoEditor.unlinkScriptAndSwitchToFreeform')}
                className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2 text-[11px] font-medium text-[#d0d6e0] bg-[#08090a] rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Linked Script Readiness Hint when footage hasn't been dropped yet */}
        {linkedScript && editorStats.clipCount === 0 && (
          <div
            data-testid="video-editor-linked-script-ready-hint"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#08090a] border border-white/[0.08] text-[11px] text-[#8a8f98]"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#c4b5fd] shrink-0" aria-hidden="true" />
            <span className="truncate">
              {t('studio:videoEditor.scriptLinked')}{Array.isArray(linkedScript.timeline) ? linkedScript.timeline.length : 0}{' '}{t('studio:videoEditor.beatsDropYourFootageOrTap')}{' '}<strong className="text-[#f7f8f8] font-semibold">{t('studio:videoEditor.tryDemoClip')}</strong>{' '}{t('studio:videoEditor.toPreviewScriptSyncedCaptions')}
            </span>
          </div>
        )}
      </header>

      {/* Full Rough Cut Engine — works identically in Freeform or Script-Linked mode */}
      <ScriptRoughCutEditor
        script={linkedScript}
        visualKit={visualKit}
        onUpdateScript={onUpdateScript}
        onEditorStateChange={handleEditorStateChange}
      />

      {/* Mobile Script Linker Sheet */}
      <MobileSheet
        open={mobilePickerOpen}
        onClose={() => setMobilePickerOpen(false)}
        overlayId="mobile-video-editor-script-picker"
        testId="mobile-video-editor-script-picker"
        title={t('studio:videoEditor.linkScriptOptional')}
        subtitle={t('studio:auto.useFreeformModeOrAlign')}
        heightMode="auto"
      >
        {renderScriptOptionsList(true)}
      </MobileSheet>
    </div>
  );
};

export default VideoEditorWorkspaceView;
