import React, { useEffect, useState } from 'react';
import { Camera, History, RotateCcw, Trash2, X } from 'lucide-react';
import type { CarouselDeck } from '../utils/carouselUtils';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getIntlLocale } from '../i18n/formatters.ts';

interface CarouselSnapshotsModalProps {
  isOpen: boolean;
  onClose: () => void;
  deck: CarouselDeck;
  onCreateSnapshot: (label: string) => void;
  onRestoreSnapshot: (snapshotId: string) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
}

export const CarouselSnapshotsModal: React.FC<CarouselSnapshotsModalProps> = ({
  isOpen,
  onClose,
  deck,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
}) => {
  useRequireNamespace('visual');
  const { t, language } = useLanguage();
  const snapshots = deck.snapshots ?? [];
  const [labelInput, setLabelInput] = useState('');

  useEffect(() => {
    if (isOpen) {
      setLabelInput(`v${snapshots.length + 1} Layout`);
    }
  }, [isOpen, snapshots.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateSnapshot(labelInput.trim() || `v${snapshots.length + 1} Layout`);
    setLabelInput('');
  };

  const modalContent = (
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto`}
      role="dialog"
      aria-modal="true"
      aria-label={t('visual:carouselSnapshots.deckVersionSnapshots')}
      onClick={onClose}
    >
      <div
        data-testid="carousel-snapshots-modal"
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-[#0B1115] border border-[#24353F] rounded-xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#1C2A32] bg-[#080D11]">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#2BB3C0]" />
            <div>
              <h3 className="text-sm font-bold text-[#F1F5F6]">{t('visual:carouselSnapshots.versionSnapshots')}{snapshots.length}/6)
              </h3>
              <p className="text-[11px] text-[#8CA0AB]">{t('visual:carouselSnapshots.saveNamedLayoutVersionsBefore')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('visual:carouselSnapshots.closeSnapshotsModal')}
            className="p-1.5 text-[#8CA0AB] hover:text-[#F1F5F6] rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <form onSubmit={handleSave} className="flex items-center gap-2">
            <input
              type="text"
              aria-label={t('visual:carouselSnapshots.snapshotLabel')}
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder={t('visual:carouselSnapshots.eGV1MinimalDarkroom')}
              maxLength={64}
              className="flex-1 px-3 py-2 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#080D11] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
            />
            <button
              type="submit"
              data-testid="save-carousel-snapshot-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />{t('visual:carouselSnapshots.saveSnapshot')}</button>
          </form>

          {snapshots.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#7D939E] bg-[#080D11] border border-[#1A2830] rounded-lg">{t('visual:carouselSnapshots.noSavedSnapshotsYetSave')}</div>
          ) : (
            <div className="divide-y divide-[#1A2830] border border-[#1A2830] rounded-lg bg-[#080D11] overflow-hidden">
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  data-testid="carousel-snapshot-item"
                  className="flex items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F1F5F6] truncate">
                      {snap.label}
                    </div>
                    <div className="text-[11px] font-mono text-[#7D939E] tabular-nums">
                      {t('visual:plurals.slides', { count: snap.slides.length })} · {new Date(snap.createdAt).toLocaleString(getIntlLocale(language))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid="restore-carousel-snapshot-btn"
                      onClick={() => {
                        onRestoreSnapshot(snap.id);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />{t('visual:carouselSnapshots.restore')}</button>
                    <button
                      type="button"
                      aria-label={t('visual:auto.deleteSnapshot', { v1: snap.label })}
                      onClick={() => onDeleteSnapshot(snap.id)}
                      className="p-1.5 text-[#7D939E] hover:text-[#F87171] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="carousel-snapshots-modal" onForceClose={onClose} lockScroll>
      {modalContent}
    </OverlayPortal>
  );
};
