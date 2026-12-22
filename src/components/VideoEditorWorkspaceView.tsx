import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileText,
  Link2,
  Monitor,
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
import { buildDesktopHandoffUrl } from '../utils/reelProjectStages';

export interface VideoEditorWorkspaceViewProps {
  scripts: ScriptBlueprint[];
  linkedScriptId: string | null;
  onSelectLinkedScriptId: (scriptId: string | null) => void;
  visualKit?: VisualKitSummary | null;
  onUpdateScript?: (script: ScriptBlueprint) => void;
  onOpenScriptInStudio?: (scriptId: string) => void;
  onMarkAsPosted?: (script: ScriptBlueprint) => void;
}

export const VideoEditorWorkspaceView: React.FC<VideoEditorWorkspaceViewProps> = ({
  scripts,
  linkedScriptId,
  onSelectLinkedScriptId,
  visualKit = null,
  onUpdateScript,
  onOpenScriptInStudio,
  onMarkAsPosted,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  const [mobileEditorBypassed, setMobileEditorBypassed] = useState(false);
  const [copiedScriptNotice, setCopiedScriptNotice] = useState(false);
  const [copiedDesktopLinkNotice, setCopiedDesktopLinkNotice] = useState(false);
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

  const copyTextSafely = useCallback(async (text: string): Promise<boolean> => {
    if (!text) return false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through to textarea fallback
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }, []);

  const handleMarkScriptPosted = useCallback(
    (target: ScriptBlueprint) => {
      if (onMarkAsPosted) {
        onMarkAsPosted(target);
      } else if (onUpdateScript) {
        onUpdateScript({
          ...target,
          productionStage: 'posted',
          updatedAt: new Date().toISOString(),
        });
      }
    },
    [onMarkAsPosted, onUpdateScript]
  );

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
            Freeform / No Script
          </div>
          <div className="text-[11px] text-[#8a8f98] truncate">
            Drop clips &amp; cut dead air, captions, -14 LUFS &amp; MP4 immediately
          </div>
        </div>
        {!linkedScript && <Check className="w-4 h-4 text-[#22c55e] shrink-0" />}
      </button>

      {linkableScripts.length > 0 && (
        <div className="pt-1.5 pb-0.5 px-1 text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">
          Saved Scripts ({linkableScripts.length})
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
                  {s.title || 'Untitled Script'}
                </div>
                <div className="text-[11px] text-[#8a8f98] font-mono tabular-nums">
                  {beatCount} {beatCount === 1 ? 'beat' : 'beats'}
                  {s.roughCutEdl ? ' · Saved EDL' : ''}
                </div>
              </div>
              {isSelected && <Check className="w-4 h-4 text-[#22c55e] shrink-0" />}
            </button>
          );
        })}

        {linkableScripts.length === 0 && (
          <div className="px-3 py-3 text-xs text-[#8a8f98] text-center bg-[#08090a] rounded-lg border border-white/[0.09]">
            No saved scripts yet — Freeform mode has every editing tool ready.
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
                Edit
              </h1>
              <p className="hidden md:block text-xs text-[#8a8f98] truncate">
                Timeline, captions &amp; export
              </p>
              <div className="flex md:hidden items-center gap-1.5 min-w-0">
                <Scissors className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" aria-hidden="true" />
                <span className="text-xs font-medium text-[#d0d6e0] truncate">
                  {linkedScript ? 'Script-Linked Cut' : 'Freeform Cut'}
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
                  {linkedScript.title || 'Untitled Script'}
                </span>
                {onOpenScriptInStudio && (
                  <button
                    type="button"
                    data-testid="video-editor-open-linked-script-btn"
                    onClick={() => onOpenScriptInStudio(linkedScript.id)}
                    title="Open linked script in Script Studio"
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#f7f8f8] bg-[#08090a] hover:bg-[#111215] rounded border border-white/[0.1] cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                    <span>Script</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="video-editor-clear-script-btn"
                  onClick={() => handleChooseScript(null)}
                  aria-label="Unlink script and switch to Freeform mode"
                  className="inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 text-[11px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] bg-[#08090a] hover:bg-[#111215] rounded cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              </div>
            )}

            {/* Desktop Mark as Posted CTA */}
            {linkedScript && (
              <button
                type="button"
                data-testid="desktop-mark-posted-btn"
                onClick={() => handleMarkScriptPosted(linkedScript)}
                className={`hidden md:inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  linkedScript.productionStage === 'posted'
                    ? 'bg-[#22c55e]/15 border border-[#22c55e]/40 text-[#22c55e]'
                    : 'bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a]'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{linkedScript.productionStage === 'posted' ? 'Posted' : 'Mark as Posted'}</span>
              </button>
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
                <span>{linkedScript ? 'Switch Script' : 'Link Script'}</span>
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
                  aria-label="Link a script to Video Editor"
                  data-testid="video-editor-link-script-menu"
                  className="absolute right-0 mt-1.5 w-[340px] rounded-xl bg-[#111215] border border-white/[0.12] shadow-2xl p-2.5 z-50"
                >
                  <div className="flex items-center justify-between px-1 pb-2 mb-1.5 border-b border-white/[0.08]">
                    <span className="text-[11px] font-semibold text-[#f7f8f8]">
                      Script Alignment &amp; Beat Matching
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#c4b5fd]">
                      <Sparkles className="w-3 h-3" aria-hidden="true" />
                      Optional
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
              <span>{linkedScript ? 'Switch' : 'Link Script'}</span>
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
                {linkedScript.title || 'Untitled Script'}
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
                  <span>Script</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleChooseScript(null)}
                aria-label="Unlink script and switch to Freeform mode"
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
              Script linked ({Array.isArray(linkedScript.timeline) ? linkedScript.timeline.length : 0} beats) — drop your footage or tap <strong className="text-[#f7f8f8] font-semibold">Try Demo Clip</strong> to preview script-synced captions.
            </span>
          </div>
        )}
      </header>

      {/* Mobile (< md) Cross-Device Handoff Card (Stage 4 Optional) */}
      {!mobileEditorBypassed && (
        <div
          data-testid="mobile-desktop-handoff-card"
          className="md:hidden rounded-2xl bg-[#111215] border border-white/[0.09] p-5 space-y-4 text-center"
        >
          <div className="mx-auto w-11 h-11 rounded-xl bg-[#191a1f] border border-white/[0.12] flex items-center justify-center text-[#f7f8f8]">
            <Monitor className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-mono uppercase tracking-[0.14em] text-[#8a8f98]">
              Stage 4 · Optional Desktop Edit
            </div>
            <h2 className="text-base font-semibold text-[#f7f8f8]">
              Finish editing on Desktop or export in your phone editor
            </h2>
            <p className="text-xs text-[#8a8f98] leading-relaxed">
              Multi-clip timeline cuts, captions, and MP4 export are built for desktop. Copy your direct link or grab your spoken script for CapCut / Instagram Edits.
            </p>
          </div>

          <div className="space-y-2.5">
            {(() => {
              const target = linkedScript || linkableScripts[0] || null;
              const origin =
                typeof window !== 'undefined' && window.location?.origin
                  ? window.location.origin
                  : 'https://youtumax.com';
              const handoffUrl = target
                ? buildDesktopHandoffUrl(origin, target.id)
                : `${origin}/app?section=video-editor`;
              const canNativeShare =
                typeof navigator !== 'undefined' && typeof navigator.share === 'function';

              const triggerCopyLink = () => {
                void copyTextSafely(handoffUrl).then(() => {
                  setCopiedDesktopLinkNotice(true);
                  window.setTimeout(() => setCopiedDesktopLinkNotice(false), 3200);
                });
              };

              const handleOpenOnDesktop = () => {
                if (canNativeShare) {
                  void navigator
                    .share({
                      title: target?.title || 'YouTuMax Project',
                      text: 'Continue editing on desktop',
                      url: handoffUrl,
                    })
                    .catch((err: unknown) => {
                      const errName =
                        err && typeof err === 'object' && 'name' in err
                          ? String((err as { name?: unknown }).name)
                          : '';
                      if (errName === 'AbortError') return;
                      triggerCopyLink();
                    });
                  return;
                }
                triggerCopyLink();
              };

              return (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="mobile-handoff-open-desktop-btn"
                      onClick={handleOpenOnDesktop}
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {copiedDesktopLinkNotice ? (
                        <>
                          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span data-testid="mobile-handoff-link-copied">
                            Link copied — open on your computer
                          </span>
                        </>
                      ) : (
                        <>
                          <Monitor className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Open on Desktop</span>
                        </>
                      )}
                    </button>

                    {canNativeShare && (
                      <button
                        type="button"
                        data-testid="mobile-handoff-copy-link-btn"
                        onClick={triggerCopyLink}
                        className="min-h-[44px] px-3.5 rounded-xl bg-[#191a1f] border border-white/[0.12] hover:border-white/[0.2] text-[#f7f8f8] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#8a8f98]" aria-hidden="true" />
                        <span>Copy link</span>
                      </button>
                    )}
                  </div>
                </>
              );
            })()}

            <button
              type="button"
              data-testid="mobile-handoff-copy-mark-posted-btn"
              onClick={() => {
                const target = linkedScript || linkableScripts[0] || null;
                const text =
                  target?.full_spoken_script ||
                  target?.timeline?.map((b) => b.spokenScript).filter(Boolean).join('\n\n') ||
                  '';
                if (text) {
                  void copyTextSafely(text);
                }
                if (target) {
                  handleMarkScriptPosted(target);
                }
                setCopiedScriptNotice(true);
                window.setTimeout(() => setCopiedScriptNotice(false), 2600);
              }}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#191a1f] border border-white/[0.12] hover:border-white/[0.2] text-[#f7f8f8] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {copiedScriptNotice || linkedScript?.productionStage === 'posted' ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#22c55e] shrink-0" aria-hidden="true" />
                  <span>Script Copied &amp; Marked Posted</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
                  <span>Copy Script &amp; Mark Posted</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="mobile-editor-open-anyway-btn"
              onClick={() => setMobileEditorBypassed(true)}
              className="w-full min-h-[44px] px-3 rounded-xl text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] inline-flex items-center justify-center cursor-pointer"
            >
              Open editor anyway
            </button>
          </div>
        </div>
      )}

      {/* Full Rough Cut Engine — works identically in Freeform or Script-Linked mode */}
      <div className={mobileEditorBypassed ? 'block' : 'hidden md:block'}>
        <ScriptRoughCutEditor
          script={linkedScript}
          visualKit={visualKit}
          onUpdateScript={onUpdateScript}
          onEditorStateChange={handleEditorStateChange}
        />
      </div>

      {/* Mobile Script Linker Sheet */}
      <MobileSheet
        open={mobilePickerOpen}
        onClose={() => setMobilePickerOpen(false)}
        overlayId="mobile-video-editor-script-picker"
        testId="mobile-video-editor-script-picker"
        title="Link Script (Optional)"
        subtitle="Use Freeform mode or align takes to a saved script"
        heightMode="auto"
      >
        {renderScriptOptionsList(true)}
      </MobileSheet>
    </div>
  );
};

export default VideoEditorWorkspaceView;
