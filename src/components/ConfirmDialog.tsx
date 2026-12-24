import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  isBusy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  details,
  confirmLabel,
  cancelLabel,
  destructive = false,
  isBusy = false,
  onConfirm,
  onCancel,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isBusy, onCancel]);

  if (!open) return null;

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="confirm-dialog"
      onForceClose={() => {
        if (!isBusy) onCancel();
      }}
      lockScroll
    >
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/75 backdrop-blur-xs p-4`}
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#0D1418] border border-[#243640] rounded-lg shadow-2xl p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="confirm-dialog-title" className="font-display text-2xl font-bold text-[#F1F5F6]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            aria-label={t('workspace:confirmDialog.closeConfirmationDialog')}
            className="p-1 text-[#8CA0AB] hover:text-[#F1F5F6] rounded-md cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-3 text-sm text-[#A2B3BC] leading-relaxed">{description}</p>

        {details && details.length > 0 && (
          <ul className="mt-4 space-y-1.5 bg-[#090F13] border border-[#1C2A32] rounded-md p-3 text-xs text-[#C6D4DB] font-mono">
            {details.map((line, i) => (
              <li key={i} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="px-4 py-2 text-sm font-medium text-[#C6D4DB] bg-[#111B21] border border-[#263842] hover:bg-[#17242C] rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            {cancelLabel ?? t('workspace:confirmDialog.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className={`px-4 py-2 text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
              destructive
                ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                : 'bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#070B0E]'
            }`}
          >
            {isBusy ? t('workspace:confirmDialog.working') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};
