import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { AiBoard, AiBoardFolder, BoardThemeMode } from '../types/aiBoard';
import {
  clampFolderWheelScroll,
  computeFocusedFolderIndex,
  computeRotationalCardStyle,
  normalizeWheelDeltaToHorizontalPx,
} from '../utils/folderWheelUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface AiBoardFoldersWheelProps {
  folders: AiBoardFolder[];
  boards: AiBoard[];
  activeBoardId: string | undefined;
  selectedFolderId: string | null;
  themeMode: BoardThemeMode;
  onSelectFolder: (folderId: string | null) => void;
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: (folderId?: string) => void;
  onCreateFolder: (name: string) => void;
  onRenameFolder?: (folderId: string, nextName: string) => void;
  onDeleteFolder?: (folderId: string) => void;
  isBoardFullscreen?: boolean;
  embeddedInBottomBar?: boolean;
}

const CARD_WIDTH_PX = 168;
const CARD_GAP_PX = 10;

export const AiBoardFoldersWheel: React.FC<AiBoardFoldersWheelProps> = ({
  folders,
  boards,
  activeBoardId,
  selectedFolderId,
  themeMode,
  onSelectFolder,
  onSelectBoard,
  onCreateBoard,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  isBoardFullscreen = false,
  embeddedInBottomBar = false,
}) => {
  useRequireNamespace('board');
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const rootRef = useRef<HTMLDivElement | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const targetScrollRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);

  const [scrollMetrics, setScrollMetrics] = useState({
    scrollLeft: 0,
    maxScrollLeft: 0,
    clientWidth: 520,
  });

  const isLightTheme = themeMode === 'light';
  const glassSurface = isLightTheme
    ? 'bg-white/92 backdrop-blur-2xl border-slate-900/12 text-slate-900 shadow-[0_14px_38px_rgba(15,23,42,0.14)]'
    : 'bg-[#0D1016]/88 backdrop-blur-2xl border-white/[0.09] text-[#F8FAFC] shadow-[0_14px_40px_rgba(0,0,0,0.6)]';

  const activeBoards = useMemo(
    () => boards.filter((b) => !b.deletedAt && !b.archived),
    [boards]
  );

  const boardsByFolder = useMemo(() => {
    const map = new Map<string, AiBoard[]>();
    for (const b of activeBoards) {
      if (!b.folderId) continue;
      const list = map.get(b.folderId);
      if (list) list.push(b);
      else map.set(b.folderId, [b]);
    }
    return map;
  }, [activeBoards]);

  const activeFolderObj = useMemo(
    () => (selectedFolderId ? folders.find((f) => f.id === selectedFolderId) || null : null),
    [folders, selectedFolderId]
  );

  const folderCards = useMemo(() => {
    const items: Array<{
      id: string | null;
      key: string;
      name: string;
      color: string;
      boards: AiBoard[];
      isAll: boolean;
    }> = [
      {
        id: null,
        key: '__all__',
        name: 'All Boards',
        color: '#38bdf8',
        boards: activeBoards,
        isAll: true,
      },
      ...folders.map((f) => ({
        id: f.id,
        key: f.id,
        name: f.name,
        color: f.color || '#38bdf8',
        boards: boardsByFolder.get(f.id) || [],
        isAll: false,
      })),
    ];
    return items;
  }, [activeBoards, folders, boardsByFolder]);

  const focusedFolderBoards = useMemo(() => {
    if (!selectedFolderId) return activeBoards;
    return boardsByFolder.get(selectedFolderId) || [];
  }, [activeBoards, boardsByFolder, selectedFolderId]);

  const syncScrollMetrics = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setScrollMetrics({
      scrollLeft: el.scrollLeft,
      maxScrollLeft: maxScroll,
      clientWidth: el.clientWidth || 520,
    });
  }, []);

  // Smooth RAF momentum glide for wheel & chevron scrolling
  const animateScrollToTarget = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) {
      rafIdRef.current = null;
      return;
    }
    const current = el.scrollLeft;
    const target = targetScrollRef.current;
    const diff = target - current;

    if (Math.abs(diff) <= 0.6) {
      el.scrollLeft = target;
      syncScrollMetrics();
      rafIdRef.current = null;
      return;
    }

    el.scrollLeft = current + diff * 0.22;
    syncScrollMetrics();
    rafIdRef.current = window.requestAnimationFrame(animateScrollToTarget);
  }, [syncScrollMetrics]);

  const kickScrollGlide = useCallback(
    (deltaPx: number) => {
      const el = scrollerRef.current;
      if (!el) return;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      if (maxScroll <= 0) return;

      const base = rafIdRef.current !== null ? targetScrollRef.current : el.scrollLeft;
      targetScrollRef.current = clampFolderWheelScroll(base + deltaPx, maxScroll);
      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(animateScrollToTarget);
      }
    },
    [animateScrollToTarget]
  );

  // Attach NON-PASSIVE wheel listener directly on the corner-dock root when open so
  // scrolling anywhere on the folder tray, its header/top edge, or gap NEVER emits
  // a passive-listener warning and NEVER leaks zoom/pan to the underlying canvas.
  useEffect(() => {
    if (!open) return;
    const rootEl = rootRef.current;
    if (!rootEl) return;

    syncScrollMetrics();
    targetScrollRef.current = scrollerRef.current?.scrollLeft ?? 0;

    const handleNativeWheel = (event: WheelEvent) => {
      const targetEl = event.target as HTMLElement | null;
      if (
        targetEl?.closest('[data-onboarding-scroll="true"], [data-testid="onboarding-experience"]') ||
        (typeof document !== 'undefined' &&
          Boolean(document.querySelector('[data-testid="onboarding-experience"]')))
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (trayRef.current && trayRef.current.contains(event.target as Node)) {
        const horizontalPx = normalizeWheelDeltaToHorizontalPx({
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          deltaMode: event.deltaMode,
        });
        if (horizontalPx !== 0) {
          kickScrollGlide(horizontalPx);
        }
      }
    };

    rootEl.addEventListener('wheel', handleNativeWheel, { passive: false });
    window.addEventListener('resize', syncScrollMetrics);

    return () => {
      rootEl.removeEventListener('wheel', handleNativeWheel);
      window.removeEventListener('resize', syncScrollMetrics);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [open, folders.length, kickScrollGlide, syncScrollMetrics]);

  // Outside click & Escape close
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setCreatingFolder(false);
        setRenamingFolderId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setCreatingFolder(false);
        setRenamingFolderId(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleSubmitNewFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    onCreateFolder(trimmed);
    setNewFolderName('');
    setCreatingFolder(false);
    window.setTimeout(() => {
      syncScrollMetrics();
      const el = scrollerRef.current;
      if (el) {
        kickScrollGlide(el.scrollWidth);
      }
    }, 40);
  };

  const handleSubmitRename = (folderId: string) => {
    const trimmed = renameValue.trim();
    if (trimmed && onRenameFolder) {
      onRenameFolder(folderId, trimmed);
    }
    setRenamingFolderId(null);
    setRenameValue('');
  };

  const hasOverflow = scrollMetrics.maxScrollLeft > 4;
  const canScrollLeft = scrollMetrics.scrollLeft > 4;
  const canScrollRight = scrollMetrics.scrollLeft < scrollMetrics.maxScrollLeft - 4;
  const focusedIdx = computeFocusedFolderIndex({
    scrollLeft: scrollMetrics.scrollLeft,
    maxScrollLeft: scrollMetrics.maxScrollLeft,
    totalItems: folderCards.length,
  });

  return (
    <div
      ref={rootRef}
      data-testid="aiboard-folders-corner-dock"
      onPointerDown={(e) => e.stopPropagation()}
      className={
        embeddedInBottomBar
          ? 'hidden md:flex relative flex-col items-start pointer-events-auto shrink-0 select-none'
          : 'hidden md:flex flex-col items-start absolute bottom-5 left-5 z-30 select-none'
      }
    >
      {/* Expanded Rotational / Horizontal Mouse-Wheel Folder Tray */}
      {open && (
        <div
          ref={trayRef}
          data-testid="aiboard-folders-wheel-tray"
          className={`${
            embeddedInBottomBar
              ? 'absolute bottom-[calc(100%+12px)] left-0 z-40 w-[min(620px,calc(100vw-164px))]'
              : `mb-3 w-[min(640px,calc(100vw-116px))] ${isBoardFullscreen ? '' : 'md:ml-[68px]'}`
          } rounded-2xl border p-3 flex flex-col gap-2.5 animate-in fade-in slide-in-from-bottom-2 duration-150 ${glassSurface}`}
        >
          {/* Tray Header */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <FolderOpen className="w-4 h-4 text-[#38bdf8] shrink-0" />
              <span className="text-xs font-semibold tracking-tight truncate">{t('board:foldersWheel.boardFolders')}{' '}</span>
              <span className="text-[11px] font-mono tabular-nums opacity-60">
                {folders.length}
              </span>
              {hasOverflow && (
                <span
                  data-testid="aiboard-folders-wheel-indicator"
                  className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono tabular-nums opacity-65 ml-1"
                >{t('board:foldersWheel.scrollWheelToBrowse')}{' '}{focusedIdx} / {folderCards.length}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {hasOverflow && (
                <>
                  <button
                    type="button"
                    data-testid="aiboard-folders-scroll-left"
                    aria-label={t('board:foldersWheel.scrollFoldersLeft')}
                    disabled={!canScrollLeft}
                    onClick={() => kickScrollGlide(-(CARD_WIDTH_PX + CARD_GAP_PX) * 1.4)}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-25 disabled:cursor-default transition-colors ${
                      isLightTheme ? 'hover:bg-slate-900/8' : 'hover:bg-white/[0.08]'
                    }`}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid="aiboard-folders-scroll-right"
                    aria-label={t('board:foldersWheel.scrollFoldersRight')}
                    disabled={!canScrollRight}
                    onClick={() => kickScrollGlide((CARD_WIDTH_PX + CARD_GAP_PX) * 1.4)}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-25 disabled:cursor-default transition-colors ${
                      isLightTheme ? 'hover:bg-slate-900/8' : 'hover:bg-white/[0.08]'
                    }`}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                data-testid="aiboard-folders-new-btn"
                onClick={() => setCreatingFolder((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                  isLightTheme
                    ? 'bg-[#38bdf8] text-white hover:bg-sky-500'
                    : 'bg-[#38bdf8]/15 text-[#38bdf8] border border-[#38bdf8]/40 hover:bg-[#38bdf8]/25'
                }`}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{t('board:foldersWheel.newFolder')}</span>
              </button>
              <button
                type="button"
                aria-label={t('board:foldersWheel.closeFoldersTray')}
                onClick={() => setOpen(false)}
                className={`w-7 h-7 rounded-lg flex items-center justify-center opacity-65 hover:opacity-100 cursor-pointer transition-colors ${
                  isLightTheme ? 'hover:bg-slate-900/8' : 'hover:bg-white/[0.08]'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Inline Create Folder Form */}
          {creatingFolder && (
            <form
              onSubmit={handleSubmitNewFolder}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
                isLightTheme
                  ? 'bg-slate-50 border-slate-900/12'
                  : 'bg-white/[0.04] border-white/[0.10]'
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
              <input
                autoFocus
                data-testid="aiboard-new-folder-input"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={t('board:foldersWheel.folderNameEGQ3Launches')}
                className="flex-1 bg-transparent text-xs focus:outline-none placeholder:opacity-50"
              />
              <button
                type="submit"
                disabled={!newFolderName.trim()}
                className="px-2.5 py-1 rounded-lg bg-[#38bdf8] text-[#0B0D10] text-[11px] font-semibold cursor-pointer disabled:opacity-40"
              >{t('board:foldersWheel.create')}{' '}</button>
              <button
                type="button"
                onClick={() => {
                  setCreatingFolder(false);
                  setNewFolderName('');
                }}
                className="p-1 opacity-60 hover:opacity-100 cursor-pointer"
                aria-label={t('board:foldersWheel.cancelFolderCreation')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          )}

          {/* Rotational Horizontal Scroll Carousel */}
          <div className="relative">
            {canScrollLeft && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-y-0 left-0 w-10 z-20 ${
                  isLightTheme
                    ? 'bg-gradient-to-r from-white/95 to-transparent'
                    : 'bg-gradient-to-r from-[#0D1016]/95 to-transparent'
                }`}
              />
            )}
            {canScrollRight && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-y-0 right-0 w-10 z-20 ${
                  isLightTheme
                    ? 'bg-gradient-to-l from-white/95 to-transparent'
                    : 'bg-gradient-to-l from-[#0D1016]/95 to-transparent'
                }`}
              />
            )}

            <div
              ref={scrollerRef}
              data-testid="aiboard-folders-wheel-scroller"
              onScroll={syncScrollMetrics}
              className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar py-2 px-1"
              style={{ perspective: '900px' }}
            >
              {folderCards.map((item, idx) => {
                const isSelected = selectedFolderId === item.id;
                const isRenaming = !item.isAll && renamingFolderId === item.id;
                const cardCenter = idx * (CARD_WIDTH_PX + CARD_GAP_PX) + CARD_WIDTH_PX / 2;
                const viewCenter = scrollMetrics.scrollLeft + scrollMetrics.clientWidth / 2;
                const normalizedOffset =
                  scrollMetrics.clientWidth > 0
                    ? (cardCenter - viewCenter) / (scrollMetrics.clientWidth * 0.55)
                    : 0;
                const arc = hasOverflow
                  ? computeRotationalCardStyle(normalizedOffset)
                  : { rotateYDeg: 0, translateYPx: 0, scale: 1, opacity: 1 };

                return (
                  <div
                    key={item.key}
                    data-testid={`aiboard-folder-card-${item.id ?? 'all'}`}
                    onClick={() => {
                      if (isRenaming) return;
                      onSelectFolder(item.id);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (isRenaming) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectFolder(item.id);
                      }
                    }}
                    style={{
                      width: `${CARD_WIDTH_PX}px`,
                      transform: `perspective(800px) rotateY(${arc.rotateYDeg}deg) translateY(${arc.translateYPx}px) scale(${arc.scale})`,
                      opacity: isSelected ? 1 : arc.opacity,
                      transformOrigin: 'center center',
                    }}
                    className={`group/fcard shrink-0 rounded-xl border p-2.5 flex flex-col justify-between gap-2 cursor-pointer transition-[border-color,background-color,box-shadow] duration-150 will-change-transform ${
                      isSelected
                        ? isLightTheme
                          ? 'bg-violet-50 border-[#7c3aed]'
                          : 'bg-[#191a1f] border-[#7c3aed]/60'
                        : isLightTheme
                          ? 'bg-slate-50/90 border-slate-900/10 hover:border-[#38bdf8]/45'
                          : 'bg-white/[0.03] border-white/[0.08] hover:border-[#38bdf8]/40 hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        {isRenaming ? (
                          <div
                            className="flex items-center gap-1 min-w-0 flex-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              autoFocus
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSubmitRename(item.id!);
                                if (e.key === 'Escape') setRenamingFolderId(null);
                              }}
                              className="w-full min-w-0 bg-transparent border-b border-[#38bdf8] text-xs font-semibold focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label={t('board:foldersWheel.saveFolderName')}
                              onClick={() => handleSubmitRename(item.id!)}
                              className="p-0.5 text-[#38bdf8] cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs font-semibold truncate">{item.name}</span>
                        )}
                      </div>

                      {!item.isAll && !isRenaming && (
                        <div
                          className="flex items-center gap-0.5 opacity-0 group-hover/fcard:opacity-100 transition-opacity shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {onRenameFolder && (
                            <button
                              type="button"
                              aria-label={t('board:auto.rename', { v1: item.name })}
                              title={t('board:foldersWheel.renameFolder')}
                              onClick={() => {
                                setRenamingFolderId(item.id);
                                setRenameValue(item.name);
                              }}
                              className="p-0.5 rounded opacity-70 hover:opacity-100 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                          {onDeleteFolder && (
                            <button
                              type="button"
                              aria-label={t('board:auto.delete', { v1: item.name })}
                              title={t('board:foldersWheel.deleteFolder')}
                              onClick={() => {
                                if (selectedFolderId === item.id) onSelectFolder(null);
                                onDeleteFolder(item.id!);
                              }}
                              className="p-0.5 rounded opacity-70 hover:text-rose-400 hover:opacity-100 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-mono tabular-nums opacity-60">
                        {item.boards.length} {item.boards.length === 1 ? 'board' : 'boards'}
                      </div>
                      {item.boards.length > 0 ? (
                        <div className="text-[11px] opacity-75 truncate">
                          {item.boards[0].title}
                        </div>
                      ) : (
                        <div className="text-[11px] opacity-40 italic">{t('board:foldersWheel.emptyFolder')}</div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Quick + New Folder Card at End of Wheel */}
              <button
                type="button"
                onClick={() => setCreatingFolder(true)}
                style={{ width: '132px' }}
                className={`shrink-0 rounded-xl border border-dashed p-2.5 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  isLightTheme
                    ? 'border-slate-900/20 text-slate-600 hover:border-[#38bdf8] hover:text-[#38bdf8]'
                    : 'border-white/[0.14] text-[#A1A1AA] hover:border-[#38bdf8]/60 hover:text-[#38bdf8]'
                }`}
              >
                <FolderPlus className="w-4 h-4" />
                <span className="text-[11px] font-medium">{t('board:foldersWheel.newFolder')}</span>
              </button>
            </div>
          </div>

          {/* Boards inside Selected Folder (Quick 1-Click Board Switcher) */}
          <div
            className={`pt-2 border-t flex items-center gap-1.5 overflow-x-auto no-scrollbar ${
              isLightTheme ? 'border-slate-900/10' : 'border-white/[0.08]'
            }`}
          >
            <span className="text-[11px] opacity-55 shrink-0 pr-1">
              {activeFolderObj ? activeFolderObj.name : t('board:agentModals.allBoards')}:
            </span>
            {focusedFolderBoards.length === 0 ? (
              <span className="text-[11px] opacity-45 italic">{t('board:foldersWheel.noBoardsInThisFolderYet')}</span>
            ) : (
              focusedFolderBoards.slice(0, 12).map((b) => {
                const isCurrent = b.id === activeBoardId;
                return (
                  <button
                    key={b.id}
                    type="button"
                    data-testid={`aiboard-folder-board-chip-${b.id}`}
                    onClick={() => {
                      onSelectBoard(b.id);
                      setOpen(false);
                    }}
                    className={`max-w-[160px] truncate px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer shrink-0 transition-colors ${
                      isCurrent
                        ? isLightTheme
                          ? 'bg-[#38bdf8] text-white font-semibold'
                          : 'bg-[#38bdf8]/20 border border-[#38bdf8]/50 text-[#38bdf8] font-semibold'
                        : isLightTheme
                          ? 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                          : 'bg-white/[0.05] hover:bg-white/[0.10] text-zinc-200'
                    }`}
                  >
                    {b.title}
                  </button>
                );
              })
            )}
            <button
              type="button"
              onClick={() => {
                onCreateBoard(selectedFolderId || undefined);
                setOpen(false);
              }}
              className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0 transition-colors ${
                isLightTheme
                  ? 'text-[#38bdf8] hover:bg-sky-500/10'
                  : 'text-[#38bdf8] hover:bg-[#38bdf8]/15'
              }`}
            >
              <Plus className="w-3 h-3" />
              <span>{t('board:foldersWheel.newBoard')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Bottom-Left Floating Glass Folders Launcher Button */}
      <div className="relative group">
        <button
          type="button"
          data-testid="aiboard-folders-launcher-btn"
          aria-label={t('board:foldersWheel.openBoardFolders')}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={`h-10 xl:h-11 px-2.5 xl:px-3 rounded-2xl border inline-flex items-center gap-1.5 xl:gap-2 cursor-pointer transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8]/70 whitespace-nowrap shrink-0 ${
            open
              ? isLightTheme
                ? 'bg-[#7c3aed] border-[#7c3aed] text-white'
                : 'bg-[#191a1f] backdrop-blur-xl border-[#7c3aed]/60 text-[#f7f8f8]'
              : `${glassSurface} hover:border-white/[0.18]`
          }`}
        >
          {open ? (
            <FolderOpen className="w-3.5 h-3.5 xl:w-4 xl:h-4 shrink-0 transition-transform duration-150 group-hover:scale-110" />
          ) : (
            <Folder className="w-3.5 h-3.5 xl:w-4 xl:h-4 shrink-0 text-[#38bdf8] transition-transform duration-150 group-hover:scale-110" />
          )}
          <span className="text-[11px] xl:text-xs font-semibold max-w-[76px] xl:max-w-[96px] truncate whitespace-nowrap">
            {activeFolderObj ? activeFolderObj.name : t('board:sidebar.folders')}
          </span>
          <span className="text-[11px] font-mono tabular-nums opacity-65">
            {folders.length}
          </span>
        </button>

        {!open && (
          <div
            role="tooltip"
            className={`pointer-events-none absolute left-0 bottom-full mb-2.5 z-50 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 ${
              isLightTheme
                ? 'bg-white/95 border-slate-900/12 text-slate-900 shadow-lg'
                : 'bg-[#0B0D10]/95 border-white/[0.12] text-[#F8FAFC] shadow-2xl'
            }`}
          >{t('board:foldersWheel.foldersBoards')}{' '}</div>
        )}
      </div>
    </div>
  );
};
