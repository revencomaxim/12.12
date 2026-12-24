import React from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  Camera,
  FileText,
  Layers,
  LayoutTemplate,
  MessageSquareText,
  Mic,
  Sparkles,
  X,
} from 'lucide-react';
import { OverlayPortal } from './OverlayPortal';
import { MobileSheet } from './layout/MobileSheet';
import { LAYER_CLASS } from '../utils/layerScale';
import {
  STUDIO_SHELF_ORDER,
  buildFormatQuickPickChips,
  getStudioShelfConfig,
  type StudioShelfId,
} from '../utils/scriptStudioUtils';
import type { VideoRadarFormatId } from '../utils/videoRadarFormats';

interface StudioNewProjectPickerProps {
  open: boolean;
  isMobileViewport: boolean;
  onClose: () => void;
  onSelectFormat: (formatId: VideoRadarFormatId, shelfId: StudioShelfId) => void;
  onSelectQuickPath: (path: 'brief' | 'blueprints' | 'voice') => void;
}

const SHELF_ICON: Record<StudioShelfId, React.FC<{ className?: string; 'aria-hidden'?: boolean }>> = {
  scripts: FileText,
  shot_lists: Camera,
  storyboards: Layers,
  dialogue_skits: MessageSquareText,
};

const SHELF_CARD_STYLE: Record<
  StudioShelfId,
  { border: string; iconWrap: string; iconColor: string; hoverBg: string; chipActive: string }
> = {
  scripts: {
    border: 'border-[#38bdf8]/30 hover:border-[#38bdf8]/80',
    iconWrap: 'bg-[#38bdf8]/15 border-[#38bdf8]/40',
    iconColor: 'text-[#7dd3fc]',
    hoverBg: 'hover:bg-[#17120A]',
    chipActive: 'border-[#38bdf8]/35 bg-[#38bdf8]/10 text-[#7dd3fc] hover:bg-[#38bdf8]/20',
  },
  shot_lists: {
    border: 'border-[#2BB3C0]/30 hover:border-[#2BB3C0]/80',
    iconWrap: 'bg-[#2BB3C0]/15 border-[#2BB3C0]/40',
    iconColor: 'text-[#7DE3ED]',
    hoverBg: 'hover:bg-[#0B191D]',
    chipActive: 'border-[#2BB3C0]/35 bg-[#2BB3C0]/10 text-[#7DE3ED] hover:bg-[#2BB3C0]/20',
  },
  storyboards: {
    border: 'border-violet-400/30 hover:border-violet-400/80',
    iconWrap: 'bg-violet-500/15 border-violet-400/40',
    iconColor: 'text-[#C4B5FD]',
    hoverBg: 'hover:bg-[#151121]',
    chipActive: 'border-violet-400/35 bg-violet-500/12 text-violet-200 hover:bg-violet-500/22',
  },
  dialogue_skits: {
    border: 'border-emerald-400/30 hover:border-emerald-400/80',
    iconWrap: 'bg-emerald-500/15 border-emerald-400/40',
    iconColor: 'text-[#6EE7B7]',
    hoverBg: 'hover:bg-[#0A1814]',
    chipActive: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/22',
  },
};

export const StudioNewProjectPicker: React.FC<StudioNewProjectPickerProps> = ({
  open,
  isMobileViewport,
  onClose,
  onSelectFormat,
  onSelectQuickPath,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const quickChips = React.useMemo(() => buildFormatQuickPickChips(), []);

  if (!open) return null;

  const pickerBody = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {STUDIO_SHELF_ORDER.map((shelfId) => {
          const config = getStudioShelfConfig(shelfId);
          const style = SHELF_CARD_STYLE[shelfId];
          const Icon = SHELF_ICON[shelfId];
          const shelfChips = quickChips.filter((c) => c.shelfId === shelfId);

          return (
            <div
              key={shelfId}
              data-testid={`new-project-shelf-card-${shelfId}`}
              className={`rounded-xl border bg-[#090F13] transition-colors flex flex-col justify-between overflow-hidden ${style.border} ${style.hoverBg}`}
            >
              <button
                type="button"
                data-testid={`new-project-shelf-btn-${shelfId}`}
                onClick={() => onSelectFormat(config.defaultFormatId, shelfId)}
                className="w-full p-3.5 sm:p-4 text-left flex items-start gap-3 min-h-[72px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#38bdf8]"
              >
                <span
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${style.iconWrap}`}
                >
                  <Icon className={`w-5 h-5 ${style.iconColor}`} aria-hidden={true} />
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#F1F5F6]">
                      {config.singular}
                    </span>
                    <span className={`font-mono text-[10px] uppercase tracking-wider ${style.iconColor}`}>
                      {config.label}
                    </span>
                  </div>
                  <p className="text-xs text-[#94A8B3] leading-snug">
                    {config.tagline}
                  </p>
                </div>
              </button>

              {shelfChips.length > 0 && (
                <div className="px-3.5 pb-3 pt-2 border-t border-white/[0.06] flex flex-wrap gap-1.5">
                  {shelfChips.map((chip) => (
                    <button
                      key={chip.formatId}
                      type="button"
                      data-testid={`new-project-format-chip-${chip.formatId}`}
                      onClick={() => onSelectFormat(chip.formatId, shelfId)}
                      className={`inline-flex items-center min-h-[44px] md:min-h-[26px] px-3 md:px-2 py-1 md:py-0.5 rounded-md border font-mono text-[11px] md:text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${style.chipActive}`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Fast AI & Template starting paths preserved from Sprint B */}
      <div className="pt-3 border-t border-white/[0.08] space-y-2">
        <div className="text-[10.5px] font-mono uppercase tracking-[0.12em] text-[#7D939E]">
          {t('studio:newProjectPicker.orStartWithAiTemplates')}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            data-testid="new-script-path-brief"
            onClick={() => onSelectQuickPath('brief')}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left rounded-lg bg-[#090F13] border border-white/[0.08] hover:border-[#38bdf8]/55 hover:bg-white/[0.04] transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#8b5cf6] shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#F1F5F6] truncate">{t('studio:newProjectPicker.guidedAiBrief')}</span>
          </button>
          <button
            type="button"
            data-testid="new-script-path-blueprints"
            onClick={() => onSelectQuickPath('blueprints')}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left rounded-lg bg-[#090F13] border border-white/[0.08] hover:border-[#2BB3C0]/55 hover:bg-white/[0.04] transition-colors cursor-pointer"
          >
            <LayoutTemplate className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#F1F5F6] truncate">{t('studio:newProjectPicker.n10ProvenBlueprints')}</span>
          </button>
          <button
            type="button"
            data-testid="new-script-path-voice"
            onClick={() => onSelectQuickPath('voice')}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left rounded-lg bg-[#090F13] border border-white/[0.08] hover:border-emerald-400/55 hover:bg-white/[0.04] transition-colors cursor-pointer"
          >
            <Mic className="w-4 h-4 text-[#34D399] shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#F1F5F6] truncate">{t('studio:newProjectPicker.voiceBrainstorm')}</span>
          </button>
        </div>
      </div>
    </div>
  );

  if (isMobileViewport) {
    return (
      <MobileSheet
        open={open}
        onClose={onClose}
        title={t('studio:newProjectPicker.newProject')}
        subtitle="Pick a shelf or any of the 11 video formats"
        overlayId="mobile-new-script-sheet"
        testId="mobile-new-script-sheet"
        heightMode="tall"
      >
        {pickerBody}
      </MobileSheet>
    );
  }

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="studio-new-project-modal"
      onForceClose={onClose}
      lockScroll
    >
      <div
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center p-4 bg-[#06090C]/80 backdrop-blur-xs`}
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="studio-new-project-title"
          data-testid="studio-new-project-modal"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-3xl max-h-[88dvh] flex flex-col rounded-2xl border border-white/[0.12] bg-[#0D1418] shadow-2xl overflow-hidden"
        >
          <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-white/[0.08] shrink-0">
            <div>
              <h2
                id="studio-new-project-title"
                className="font-display text-lg font-bold text-[#F1F5F6]"
              >
                {t('studio:newProjectPicker.newProductionProject')}
              </h2>
              <p className="text-xs text-[#8CA0AB] mt-0.5">
                {t('studio:newProjectPicker.chooseAStudioShelfOrJump')}
              </p>
            </div>
            <button
              type="button"
              aria-label={t('studio:newProjectPicker.closeNewProjectPicker')}
              data-testid="studio-new-project-close-btn"
              onClick={onClose}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-[#8CA0AB] hover:text-[#F1F5F6] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="p-6 overflow-y-auto">{pickerBody}</div>
        </div>
      </div>
    </OverlayPortal>
  );
};
