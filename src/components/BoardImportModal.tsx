import React, { useEffect, useState } from 'react';
import { Check, FolderPlus, LayoutGrid, Plus, X } from 'lucide-react';
import type { AiBoard } from '../types/aiBoard';
import { suggestCleanBoardTitle, type ImportedBoardNodeSpec } from '../utils/boardImportUtils';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface PendingBoardImportRequest {
  sourceLabel: string;
  nodeSpec: ImportedBoardNodeSpec;
  defaultBoardTitle?: string;
}

interface BoardImportModalProps {
  isOpen: boolean;
  request: PendingBoardImportRequest | null;
  boards: AiBoard[];
  activeBoardId: string | null;
  onConfirmNewBoard: (boardTitle: string) => void;
  onConfirmExistingBoard: (boardId: string) => void;
  onClose: () => void;
}

export const BoardImportModal: React.FC<BoardImportModalProps> = ({
  isOpen,
  request,
  boards,
  activeBoardId,
  onConfirmNewBoard,
  onConfirmExistingBoard,
  onClose,
}) => {
  useRequireNamespace('board');
  const { t } = useLanguage();
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [newBoardTitle, setNewBoardTitle] = useState('');
  const [selectedBoardId, setSelectedBoardId] = useState<string>('');

  const availableBoards = boards.filter((b) => !b.deletedAt);
  const sortedBoards = [...availableBoards].sort((a, b) => {
    if (a.id === activeBoardId) return -1;
    if (b.id === activeBoardId) return 1;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  useEffect(() => {
    if (!isOpen || !request) return;
    setMode('new');
    setNewBoardTitle(
      suggestCleanBoardTitle(request.defaultBoardTitle || request.nodeSpec.title)
    );
    const defaultExisting =
      (activeBoardId && availableBoards.some((b) => b.id === activeBoardId)
        ? activeBoardId
        : sortedBoards[0]?.id) || '';
    setSelectedBoardId(defaultExisting);
  }, [isOpen, request, activeBoardId]);

  if (!isOpen || !request) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'new') {
      const clean = newBoardTitle.trim() || suggestCleanBoardTitle(request.nodeSpec.title);
      onConfirmNewBoard(clean);
    } else if (selectedBoardId) {
      onConfirmExistingBoard(selectedBoardId);
    }
  };

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="board-import-modal" onForceClose={onClose} lockScroll>
    <div
      data-testid="board-import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="board-import-modal-title"
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm`}
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] rounded-2xl border border-white/[0.10] bg-[#0E1013] text-[#F3F4F6] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              {request.sourceLabel}
            </div>
            <h3
              id="board-import-modal-title"
              className="text-sm font-semibold text-[#F3F4F6] mt-0.5 truncate"
            >{t('board:importModal.sendToAgentBoard')}{' '}</h3>
            <p className="text-xs text-zinc-400 mt-0.5 line-clamp-1">
              {request.nodeSpec.title}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('board:importModal.closeBoardImportDialog')}
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Destination Options */}
        <div className="p-5 space-y-3">
          {/* Option 1: Create New Board (Primary Default) */}
          <div
            data-testid="board-import-option-new"
            onClick={() => setMode('new')}
            className={`rounded-xl border p-3.5 transition-colors cursor-pointer ${
              mode === 'new'
                ? 'border-[#38bdf8]/55 bg-[#14171C]'
                : 'border-white/[0.08] bg-[#111317] hover:border-white/[0.16]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderPlus
                  className={`w-4 h-4 shrink-0 ${
                    mode === 'new' ? 'text-[#38bdf8]' : 'text-zinc-400'
                  }`}
                />
                <span className="text-xs font-semibold text-[#F3F4F6]">{t('board:importModal.createNewBoard')}{' '}</span>
                <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] font-mono text-zinc-300">{t('board:importModal.recommended')}{' '}</span>
              </div>
              <span
                className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                  mode === 'new'
                    ? 'border-[#38bdf8] bg-[#38bdf8] text-[#0B0C0E]'
                    : 'border-white/[0.20]'
                }`}
              >
                {mode === 'new' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-1.5 leading-relaxed">{t('board:importModal.opensACleanDedicatedBoardWired')}{' '}</p>
            {mode === 'new' && (
              <div className="mt-3" onClick={(e) => e.stopPropagation()}>
                <label
                  htmlFor="board-import-new-title-input"
                  className="block text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1"
                >{t('board:importModal.boardTitle')}{' '}</label>
                <input
                  id="board-import-new-title-input"
                  data-testid="board-import-new-title-input"
                  type="text"
                  value={newBoardTitle}
                  onChange={(e) => setNewBoardTitle(e.target.value)}
                  placeholder={t('board:importModal.enterATitleForTheNew')}
                  className="w-full px-3 py-2 rounded-lg border border-white/[0.10] bg-[#0B0C0E] text-xs text-[#F3F4F6] placeholder-zinc-500 focus:outline-none focus:border-[#38bdf8]/60"
                />
              </div>
            )}
          </div>

          {/* Option 2: Add to Existing Board */}
          {sortedBoards.length > 0 && (
            <div
              data-testid="board-import-option-existing"
              onClick={() => setMode('existing')}
              className={`rounded-xl border p-3.5 transition-colors cursor-pointer ${
                mode === 'existing'
                  ? 'border-[#38bdf8]/55 bg-[#14171C]'
                  : 'border-white/[0.08] bg-[#111317] hover:border-white/[0.16]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <LayoutGrid
                    className={`w-4 h-4 shrink-0 ${
                      mode === 'existing' ? 'text-[#38bdf8]' : 'text-zinc-400'
                    }`}
                  />
                  <span className="text-xs font-semibold text-[#F3F4F6]">{t('board:importModal.addToExistingBoard')}{' '}</span>
                </div>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                    mode === 'existing'
                      ? 'border-[#38bdf8] bg-[#38bdf8] text-[#0B0C0E]'
                      : 'border-white/[0.20]'
                  }`}
                >
                  {mode === 'existing' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 mt-1.5">{t('board:importModal.autoPlacesInOpenSpaceWithout')}{' '}</p>

              {mode === 'existing' && (
                <div
                  className="mt-3 max-h-[168px] overflow-y-auto space-y-1.5 pr-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  {sortedBoards.map((b) => {
                    const isActive = b.id === activeBoardId;
                    const isPicked = b.id === selectedBoardId;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        data-testid={`board-import-existing-${b.id}`}
                        onClick={() => setSelectedBoardId(b.id)}
                        className={`w-full px-3 py-2 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isPicked
                            ? 'border-[#38bdf8]/50 bg-[#0B0C0E] text-white'
                            : 'border-white/[0.07] bg-[#0B0C0E]/60 text-zinc-300 hover:border-white/[0.16]'
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="text-xs font-medium truncate">{b.title}</span>
                          {isActive && (
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[9.5px] font-mono text-zinc-300 shrink-0">{t('board:importModal.active')}{' '}</span>
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-zinc-500 shrink-0 tabular-nums">
                          {b.nodes.length}{' '}{t('board:importModal.cards')}{' '}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#0B0C0E] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-white/[0.08] bg-transparent hover:bg-white/[0.05] text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
          >{t('board:importModal.cancel')}{' '}</button>
          <button
            type="submit"
            data-testid="board-import-confirm-btn"
            disabled={mode === 'existing' && !selectedBoardId}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#38bdf8] text-[#0B0C0E] hover:opacity-90 text-xs font-semibold transition-opacity cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{mode === 'new' ? t('board:auto.createBoardOpen') : t('board:auto.addToBoard')}</span>
          </button>
        </div>
      </form>
    </div>
    </OverlayPortal>
  );
};
