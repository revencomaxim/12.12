import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Bookmark,
  Check,
  FileText,
  Folder,
  LayoutGrid,
  LayoutTemplate,
  Pencil,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  StickyNote,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { BOARD_TEMPLATES, getLocalizedSlashPrompts } from '../data/aiBoardTemplates';
import type {
  AiBoard,
  AiBoardFolder,
  BoardTemplate,
  BoardThemeMode,
  SlashPromptItem,
  VaultItem,
} from '../types/aiBoard';
import type { IdeaNote, ScriptBlueprint } from '../types/script';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type LibraryDockTab = 'boards' | 'prompts' | 'vault' | 'templates';

export interface AiBoardLibraryDockProps {
  themeMode: BoardThemeMode;
  compact?: boolean;
  boards: AiBoard[];
  activeBoardId: string | undefined;
  folders: AiBoardFolder[];
  selectedFolderId: string | null;
  customPrompts: SlashPromptItem[];
  vaultItems: VaultItem[];
  ideaNotes: IdeaNote[];
  scripts: ScriptBlueprint[];
  customTemplates: BoardTemplate[];
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: (folderId?: string) => void;
  onLaunchFiveStepSystem: () => void;
  onRenameBoard: (boardId: string, nextTitle: string) => void;
  onMoveBoardToFolder: (boardId: string, folderId: string | undefined) => void;
  onTogglePinBoard: (board: AiBoard) => void;
  onToggleArchiveBoard: (board: AiBoard) => void;
  onSoftDeleteBoard: (boardId: string) => void;
  onRestoreBoard: (boardId: string) => void;
  onDeleteBoardPermanently: (boardId: string) => void;
  onAddPromptAsNode: (prompt: SlashPromptItem) => void;
  onRunPromptInAgent: (prompt: SlashPromptItem) => void;
  onSaveCustomPrompt: (prompt: SlashPromptItem) => void;
  onDeleteCustomPrompt: (id: string) => void;
  onDropVaultItemToCanvas: (item: VaultItem) => void;
  onDropQuickNoteToCanvas: (note: IdeaNote) => void;
  onDropScriptToCanvas: (script: ScriptBlueprint) => void;
  onLaunchTemplate: (tpl: BoardTemplate) => void;
  onSaveCurrentBoardAsTemplate: () => void;
  onDeleteCustomTemplate: (id: string) => void;
  embeddedInBottomBar?: boolean;
}

const LIBRARY_TABS: Array<{
  id: LibraryDockTab;
  label: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'boards', label: 'Boards', Icon: LayoutGrid },
  { id: 'prompts', label: 'Prompts', Icon: Terminal },
  { id: 'vault', label: 'Vault', Icon: Bookmark },
  { id: 'templates', label: 'Templates', Icon: LayoutTemplate },
];

export const AiBoardLibraryDock: React.FC<AiBoardLibraryDockProps> = ({
  themeMode,
  compact = false,
  embeddedInBottomBar = false,
  boards,
  activeBoardId,
  folders,
  selectedFolderId,
  customPrompts,
  vaultItems,
  ideaNotes,
  scripts,
  customTemplates,
  onSelectBoard,
  onCreateBoard,
  onLaunchFiveStepSystem,
  onRenameBoard,
  onMoveBoardToFolder,
  onTogglePinBoard,
  onToggleArchiveBoard,
  onSoftDeleteBoard,
  onRestoreBoard,
  onDeleteBoardPermanently,
  onAddPromptAsNode,
  onRunPromptInAgent,
  onSaveCustomPrompt,
  onDeleteCustomPrompt,
  onDropVaultItemToCanvas,
  onDropQuickNoteToCanvas,
  onDropScriptToCanvas,
  onLaunchTemplate,
  onSaveCurrentBoardAsTemplate,
  onDeleteCustomTemplate,
}) => {
  useRequireNamespace('board');
  const { t: tUi } = useLanguage();
  const [openTab, setOpenTab] = useState<LibraryDockTab | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Boards tab local state
  const [boardSearch, setBoardSearch] = useState('');
  const [boardFilter, setBoardFilter] = useState<'active' | 'pinned' | 'archived' | 'trash'>('active');
  const [renamingBoardId, setRenamingBoardId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Prompts tab local state
  const [promptSearch, setPromptSearch] = useState('');
  const [creatingPrompt, setCreatingPrompt] = useState(false);
  const [newPromptLabel, setNewPromptLabel] = useState('');
  const [newPromptCommand, setNewPromptCommand] = useState('');
  const [newPromptText, setNewPromptText] = useState('');

  // Vault tab local state
  const [vaultSearch, setVaultSearch] = useState('');
  const [vaultFilter, setVaultFilter] = useState<'all' | 'saved' | 'hooks' | 'notes' | 'scripts'>('all');

  // Templates tab local state
  const [templateSearch, setTemplateSearch] = useState('');

  const isLightTheme = themeMode === 'light';
  const pillSurface = isLightTheme
    ? 'bg-white/92 backdrop-blur-2xl border-slate-900/12 text-slate-900 shadow-[0_14px_38px_rgba(15,23,42,0.14)]'
    : 'bg-[#0D1016]/88 backdrop-blur-2xl border-white/[0.09] text-[#F8FAFC] shadow-[0_14px_40px_rgba(0,0,0,0.6)]';

  const popoverSurface = isLightTheme
    ? 'bg-white/95 backdrop-blur-2xl border-slate-900/12 text-slate-900 shadow-[0_20px_60px_rgba(15,23,42,0.18)]'
    : 'bg-[#0D1016]/94 backdrop-blur-2xl border-white/[0.09] text-[#F8FAFC] shadow-[0_20px_60px_rgba(0,0,0,0.72)]';

  const subtleCardClass = isLightTheme
    ? 'bg-slate-900/[0.03] border-slate-900/10 hover:border-sky-500/45'
    : 'bg-white/[0.03] border-white/[0.07] hover:border-[#38bdf8]/40';

  const inputClass = isLightTheme
    ? 'bg-slate-900/[0.04] border-slate-900/12 text-slate-900 placeholder:text-slate-400 focus:border-sky-500/70'
    : 'bg-white/[0.04] border-white/[0.09] text-white placeholder:text-zinc-500 focus:border-[#38bdf8]/60';

  // Close on outside click or Escape
  useEffect(() => {
    if (!openTab) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (rootRef.current && target && !rootRef.current.contains(target)) {
        setOpenTab(null);
        setRenamingBoardId(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenTab(null);
        setRenamingBoardId(null);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openTab]);

  // Filtered boards
  const filteredBoards = useMemo(() => {
    const q = boardSearch.trim().toLowerCase();
    return boards
      .filter((b) => {
        if (boardFilter === 'trash') return Boolean(b.deletedAt);
        if (b.deletedAt) return false;
        if (boardFilter === 'archived') return Boolean(b.archived);
        if (b.archived) return false;
        if (boardFilter === 'pinned' && !(b.pinned || b.starred)) return false;
        return true;
      })
      .filter((b) => {
        if (!q) return true;
        return (
          b.title.toLowerCase().includes(q) ||
          (b.description || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aPin = a.pinned || a.starred ? 1 : 0;
        const bPin = b.pinned || b.starred ? 1 : 0;
        if (aPin !== bPin) return bPin - aPin;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [boards, boardFilter, boardSearch]);

  // Filtered prompts
  const allPrompts = useMemo(() => {
    const customMarked = customPrompts.map((p) => ({ ...p, isCustom: true }));
    return [...customMarked, ...getLocalizedSlashPrompts()];
  }, [customPrompts]);

  const filteredPrompts = useMemo(() => {
    const q = promptSearch.trim().toLowerCase();
    if (!q) return allPrompts;
    return allPrompts.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.command.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.promptText.toLowerCase().includes(q)
    );
  }, [allPrompts, promptSearch]);

  // Unified Vault feed (Saved Vault items + Quick Notes + Reference Blueprints/Scripts)
  type UnifiedVaultEntry =
    | { entryKind: 'vault'; id: string; title: string; subtitle: string; badge: string; updatedAt: string; item: VaultItem }
    | { entryKind: 'note'; id: string; title: string; subtitle: string; badge: string; updatedAt: string; note: IdeaNote }
    | { entryKind: 'script'; id: string; title: string; subtitle: string; badge: string; updatedAt: string; script: ScriptBlueprint };

  const unifiedVaultEntries = useMemo<UnifiedVaultEntry[]>(() => {
    const entries: UnifiedVaultEntry[] = [];
    for (const item of vaultItems) {
      entries.push({
        entryKind: 'vault',
        id: `v-${item.id}`,
        title: item.title || 'Saved Item',
        subtitle: item.content || item.whyItWorks || '',
        badge: item.kind === 'hook' ? 'Hook' : item.kind === 'video' ? 'Reel' : 'Vault',
        updatedAt: item.updatedAt || item.createdAt || '',
        item,
      });
    }
    for (const note of ideaNotes) {
      entries.push({
        entryKind: 'note',
        id: `n-${note.id}`,
        title: note.title || 'Quick Note',
        subtitle: note.content || '',
        badge: 'Note',
        updatedAt: note.updatedAt || note.createdAt || '',
        note,
      });
    }
    for (const script of scripts) {
      if (script.archived) continue;
      const preview =
        script.full_spoken_script ||
        script.timeline?.[0]?.spokenScript ||
        script.subtitle ||
        script.goal ||
        '';
      entries.push({
        entryKind: 'script',
        id: `s-${script.id}`,
        title: script.title || 'Script Blueprint',
        subtitle: preview,
        badge: 'Script',
        updatedAt: script.updatedAt || script.createdAt || '',
        script,
      });
    }

    const q = vaultSearch.trim().toLowerCase();
    return entries
      .filter((entry) => {
        if (vaultFilter === 'saved') return entry.entryKind === 'vault';
        if (vaultFilter === 'hooks') return entry.entryKind === 'vault' && entry.item.kind === 'hook';
        if (vaultFilter === 'notes') return entry.entryKind === 'note';
        if (vaultFilter === 'scripts') return entry.entryKind === 'script';
        return true;
      })
      .filter((entry) => {
        if (!q) return true;
        return (
          entry.title.toLowerCase().includes(q) ||
          entry.subtitle.toLowerCase().includes(q) ||
          entry.badge.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }, [vaultItems, ideaNotes, scripts, vaultFilter, vaultSearch]);

  // Filtered templates
  const allTemplates = useMemo(() => {
    const customIds = new Set(customTemplates.map((t) => t.id));
    return [
      ...customTemplates.map((t) => ({ template: t, isCustom: true })),
      ...BOARD_TEMPLATES.filter((t) => !customIds.has(t.id)).map((t) => ({
        template: t,
        isCustom: false,
      })),
    ];
  }, [customTemplates]);

  const filteredTemplates = useMemo(() => {
    const q = templateSearch.trim().toLowerCase();
    if (!q) return allTemplates;
    return allTemplates.filter(
      ({ template }) =>
        template.title.toLowerCase().includes(q) ||
        template.category.toLowerCase().includes(q) ||
        template.description.toLowerCase().includes(q) ||
        template.formatLabel.toLowerCase().includes(q)
    );
  }, [allTemplates, templateSearch]);

  const handleSaveNewPrompt = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newPromptLabel.trim();
    const text = newPromptText.trim();
    if (!label || !text) return;
    const rawCmd = (newPromptCommand.trim() || label)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24);
    const created: SlashPromptItem = {
      id: `prompt-custom-${Date.now()}`,
      command: rawCmd || 'custom',
      label,
      category: 'Custom',
      description: text.slice(0, 88),
      promptText: text,
      toolMode: 'chat',
      isCustom: true,
      createdAt: new Date().toISOString(),
    };
    onSaveCustomPrompt(created);
    setNewPromptLabel('');
    setNewPromptCommand('');
    setNewPromptText('');
    setCreatingPrompt(false);
  };

  const commitBoardRename = (boardId: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenameBoard(boardId, trimmed);
    }
    setRenamingBoardId(null);
    setRenameDraft('');
  };

  const trashedCount = useMemo(() => boards.filter((b) => Boolean(b.deletedAt)).length, [boards]);

  return (
    <div
      ref={rootRef}
      data-testid="aiboard-library-dock"
      className={
        embeddedInBottomBar
          ? 'hidden md:flex relative flex-col items-end pointer-events-none shrink-0'
          : 'hidden md:flex flex-col items-end absolute bottom-5 right-5 z-30 pointer-events-none'
      }
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Slide-Up Floating Glass Library Popover Drawer */}
      {openTab && (
        <div
          data-testid={`aiboard-library-popover-${openTab}`}
          role="dialog"
          aria-label={tUi('board:auto.boardLibrary', { v1: openTab })}
          onWheel={(e) => e.stopPropagation()}
          className={`${
            embeddedInBottomBar ? 'absolute bottom-[calc(100%+12px)] right-0 z-40' : 'mb-3'
          } pointer-events-auto w-[370px] max-w-[calc(100vw-40px)] max-h-[62vh] flex flex-col rounded-2xl border overflow-hidden ${popoverSurface}`}
        >
          {/* Popover Header */}
          <div
            className={`flex items-center justify-between gap-2 px-3.5 py-2.5 border-b shrink-0 ${
              isLightTheme ? 'border-slate-900/10' : 'border-white/[0.08]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {openTab === 'boards' && <LayoutGrid className="w-4 h-4 text-[#38bdf8] shrink-0" />}
              {openTab === 'prompts' && <Terminal className="w-4 h-4 text-[#38bdf8] shrink-0" />}
              {openTab === 'vault' && <Bookmark className="w-4 h-4 text-[#38bdf8] shrink-0" />}
              {openTab === 'templates' && <LayoutTemplate className="w-4 h-4 text-[#38bdf8] shrink-0" />}
              <h3 className="text-[13px] font-semibold tracking-tight capitalize truncate">
                {openTab === 'boards'
                  ? tUi('board:workspace.boards')
                  : openTab === 'prompts'
                    ? tUi('board:sidebar.prompts')
                    : openTab === 'vault'
                      ? tUi('board:auto.vaultReferences')
                      : tUi('board:sidebar.templates')}
              </h3>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {openTab === 'boards' && (
                <>
                  <button
                    type="button"
                    data-testid="library-boards-5step-btn"
                    onClick={() => {
                      onLaunchFiveStepSystem();
                      setOpenTab(null);
                    }}
                    title={tUi('board:libraryDock.launch5StepContentSystem')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                      isLightTheme
                        ? 'text-slate-700 hover:bg-slate-900/6'
                        : 'text-zinc-300 hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 text-[#8b5cf6]" />
                    <span>{tUi('board:libraryDock.n5Step')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="library-boards-new-btn"
                    onClick={() => {
                      onCreateBoard(selectedFolderId || undefined);
                      setOpenTab(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#ffffff] hover:bg-[#e5e7eb] text-black cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{tUi('board:libraryDock.new')}</span>
                  </button>
                </>
              )}

              {openTab === 'prompts' && (
                <button
                  type="button"
                  data-testid="library-prompts-new-btn"
                  onClick={() => setCreatingPrompt((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#ffffff] hover:bg-[#e5e7eb] text-black cursor-pointer transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  <span>{tUi('board:libraryDock.new')}</span>
                </button>
              )}

              {openTab === 'templates' && (
                <button
                  type="button"
                  data-testid="library-templates-save-current-btn"
                  onClick={onSaveCurrentBoardAsTemplate}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#38bdf8]/18 border border-[#38bdf8]/45 text-[#38bdf8] hover:bg-[#38bdf8]/28 cursor-pointer transition-colors"
                >
                  <Star className="w-3 h-3" />
                  <span>{tUi('board:libraryDock.saveCurrent')}</span>
                </button>
              )}

              <button
                type="button"
                aria-label={tUi('board:libraryDock.closeLibraryPanel')}
                onClick={() => setOpenTab(null)}
                className={`w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                  isLightTheme
                    ? 'text-slate-500 hover:bg-slate-900/6 hover:text-slate-900'
                    : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* ───────────── BOARDS TAB ───────────── */}
          {openTab === 'boards' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="px-3 pt-2.5 pb-2 space-y-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
                  <input
                    type="text"
                    value={boardSearch}
                    onChange={(e) => setBoardSearch(e.target.value)}
                    placeholder={tUi('board:libraryDock.searchBoards')}
                    className={`w-full pl-8 pr-3 py-1.5 rounded-xl border text-xs focus:outline-none ${inputClass}`}
                  />
                </div>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'active', label: 'Active' },
                      { id: 'pinned', label: 'Pinned' },
                      { id: 'archived', label: 'Archived' },
                      { id: 'trash', label: trashedCount > 0 ? `Trash (${trashedCount})` : 'Trash' },
                    ] as const
                  ).map((f) => {
                    const active = boardFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setBoardFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#38bdf8]/18 text-[#38bdf8] border border-[#38bdf8]/40'
                            : isLightTheme
                              ? 'text-slate-600 hover:bg-slate-900/6 border border-transparent'
                              : 'text-zinc-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-3 space-y-1.5">
                {filteredBoards.length === 0 ? (
                  <div className="py-8 text-center text-xs opacity-60">{tUi('board:libraryDock.no')}{' '}{boardFilter}{' '}{tUi('board:libraryDock.boardsMatchYourFilter')}{' '}</div>
                ) : (
                  filteredBoards.map((board) => {
                    const isCurrent = board.id === activeBoardId;
                    const isPinned = Boolean(board.pinned || board.starred);
                    const isRenaming = renamingBoardId === board.id;
                    return (
                      <div
                        key={board.id}
                        data-testid={`library-board-row-${board.id}`}
                        className={`rounded-xl border p-2.5 transition-colors ${
                          isCurrent
                            ? isLightTheme
                              ? 'bg-sky-100/90 border-[#38bdf8]/60'
                              : 'bg-[#38bdf8]/12 border-[#38bdf8]/45'
                            : subtleCardClass
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          {isRenaming ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                commitBoardRename(board.id);
                              }}
                              className="flex items-center gap-1 flex-1 min-w-0"
                            >
                              <input
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onBlur={() => commitBoardRename(board.id)}
                                className={`flex-1 min-w-0 px-2 py-1 rounded-lg border text-xs focus:outline-none ${inputClass}`}
                              />
                              <button
                                type="submit"
                                aria-label={tUi('board:libraryDock.saveBoardName')}
                                className="w-6 h-6 rounded-lg bg-[#ffffff] text-black inline-flex items-center justify-center cursor-pointer shrink-0"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (boardFilter === 'trash') {
                                  onRestoreBoard(board.id);
                                } else {
                                  onSelectBoard(board.id);
                                }
                                setOpenTab(null);
                              }}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5">
                                {isPinned && <Pin className="w-3 h-3 text-[#38bdf8] shrink-0" />}
                                <span className="text-xs font-semibold truncate">{board.title}</span>
                              </div>
                              <div className="mt-0.5 text-[10px] opacity-60 flex items-center gap-2">
                                <span>{board.nodes.length}{' '}{tUi('board:libraryDock.cards')}</span>
                                {board.folderId && (
                                  <span className="inline-flex items-center gap-0.5 truncate">
                                    <Folder className="w-2.5 h-2.5 shrink-0" />
                                    {folders.find((f) => f.id === board.folderId)?.name || tUi('board:libraryDock.folder')}
                                  </span>
                                )}
                              </div>
                            </button>
                          )}

                          {!isRenaming && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              {boardFilter === 'trash' ? (
                                <>
                                  <button
                                    type="button"
                                    title={tUi('board:libraryDock.restoreBoard')}
                                    onClick={() => onRestoreBoard(board.id)}
                                    className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-emerald-400 hover:bg-emerald-500/15 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    title={tUi('board:libraryDock.deletePermanently')}
                                    onClick={() => onDeleteBoardPermanently(board.id)}
                                    className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    title={tUi('board:libraryDock.renameBoard')}
                                    onClick={() => {
                                      setRenamingBoardId(board.id);
                                      setRenameDraft(board.title);
                                    }}
                                    className="w-6 h-6 rounded-lg inline-flex items-center justify-center opacity-65 hover:opacity-100 hover:bg-white/[0.08] cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    title={isPinned ? tUi('board:auto.unpinBoard') : tUi('board:auto.pinBoard')}
                                    onClick={() => onTogglePinBoard(board)}
                                    className={`w-6 h-6 rounded-lg inline-flex items-center justify-center cursor-pointer ${
                                      isPinned
                                        ? 'text-[#38bdf8]'
                                        : 'opacity-65 hover:opacity-100 hover:bg-white/[0.08]'
                                    }`}
                                  >
                                    <Pin className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    title={board.archived ? tUi('board:auto.unarchiveBoard') : tUi('board:workspace.archiveBoard')}
                                    onClick={() => onToggleArchiveBoard(board)}
                                    className="w-6 h-6 rounded-lg inline-flex items-center justify-center opacity-65 hover:opacity-100 hover:bg-white/[0.08] cursor-pointer"
                                  >
                                    {board.archived ? (
                                      <ArchiveRestore className="w-3 h-3" />
                                    ) : (
                                      <Archive className="w-3 h-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    title={tUi('board:libraryDock.moveToTrash')}
                                    onClick={() => onSoftDeleteBoard(board.id)}
                                    className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-rose-400/80 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>

                        {boardFilter !== 'trash' && folders.length > 0 && !isRenaming && (
                          <div className="mt-2 pt-1.5 border-t border-white/[0.06] flex items-center justify-between gap-2">
                            <span className="text-[10px] opacity-55">{tUi('board:libraryDock.folder')}</span>
                            <div className="w-36 min-w-0">
                              <ObsidianSelect
                                size="sm"
                                ariaLabel={`Assign folder for ${board.title}`}
                                value={board.folderId || ''}
                                onChange={(val) =>
                                  onMoveBoardToFolder(board.id, val || undefined)
                                }
                                placeholder={tUi('board:libraryDock.noFolder')}
                                options={[
                                  { value: '', label: 'No folder' },
                                  ...folders.map((folder) => ({
                                    value: folder.id,
                                    label: folder.name,
                                  })),
                                ]}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ───────────── PROMPTS TAB ───────────── */}
          {openTab === 'prompts' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="px-3 pt-2.5 pb-2 space-y-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
                  <input
                    type="text"
                    value={promptSearch}
                    onChange={(e) => setPromptSearch(e.target.value)}
                    placeholder={tUi('board:libraryDock.searchPromptsOrCommands')}
                    className={`w-full pl-8 pr-3 py-1.5 rounded-xl border text-xs focus:outline-none ${inputClass}`}
                  />
                </div>

                {creatingPrompt && (
                  <form
                    onSubmit={handleSaveNewPrompt}
                    className={`p-2.5 rounded-xl border space-y-2 ${subtleCardClass}`}
                  >
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        required
                        value={newPromptLabel}
                        onChange={(e) => setNewPromptLabel(e.target.value)}
                        placeholder={tUi('board:libraryDock.promptTitle')}
                        className={`px-2 py-1.5 rounded-lg border text-xs focus:outline-none ${inputClass}`}
                      />
                      <input
                        type="text"
                        value={newPromptCommand}
                        onChange={(e) => setNewPromptCommand(e.target.value)}
                        placeholder={tUi('board:libraryDock.commandOptional')}
                        className={`px-2 py-1.5 rounded-lg border text-xs font-mono focus:outline-none ${inputClass}`}
                      />
                    </div>
                    <textarea
                      required
                      rows={2}
                      value={newPromptText}
                      onChange={(e) => setNewPromptText(e.target.value)}
                      placeholder={tUi('board:libraryDock.writeThePromptInstructions')}
                      className={`w-full px-2 py-1.5 rounded-lg border text-xs resize-none focus:outline-none ${inputClass}`}
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCreatingPrompt(false)}
                        className="px-2.5 py-1 rounded-lg text-[11px] opacity-70 hover:opacity-100 cursor-pointer"
                      >{tUi('board:libraryDock.cancel')}{' '}</button>
                      <button
                        type="submit"
                        className="px-3 py-1 rounded-lg text-[11px] font-semibold bg-[#ffffff] text-black hover:bg-[#e5e7eb] cursor-pointer"
                      >{tUi('board:libraryDock.savePrompt')}{' '}</button>
                    </div>
                  </form>
                )}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-3 space-y-1.5">
                {filteredPrompts.length === 0 ? (
                  <div className="py-8 text-center text-xs opacity-60">{tUi('board:libraryDock.noPromptsFound')}</div>
                ) : (
                  filteredPrompts.map((prompt) => (
                    <div
                      key={prompt.id}
                      className={`rounded-xl border p-2.5 space-y-1.5 transition-colors ${subtleCardClass}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] font-semibold text-[#38bdf8]">
                              /{prompt.command}
                            </span>
                            <span className="text-xs font-semibold truncate">{prompt.label}</span>
                          </div>
                          <p className="text-[11px] opacity-65 line-clamp-2 mt-0.5 leading-snug">
                            {prompt.description || prompt.promptText}
                          </p>
                        </div>
                        {prompt.isCustom && (
                          <button
                            type="button"
                            title={tUi('board:libraryDock.deleteCustomPrompt')}
                            onClick={() => onDeleteCustomPrompt(prompt.id)}
                            className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-rose-400/80 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            onAddPromptAsNode(prompt);
                            setOpenTab(null);
                          }}
                          className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                            isLightTheme
                              ? 'border-slate-900/12 hover:bg-slate-900/6'
                              : 'border-white/[0.1] hover:bg-white/[0.07]'
                          }`}
                        >
                          <Plus className="w-3 h-3" />
                          <span>{tUi('board:libraryDock.addNode')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onRunPromptInAgent(prompt);
                            setOpenTab(null);
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-[#38bdf8]/18 border border-[#38bdf8]/45 text-[#38bdf8] hover:bg-[#38bdf8]/28 cursor-pointer transition-colors"
                        >
                          <Play className="w-3 h-3" />
                          <span>{tUi('board:libraryDock.runInAiAgent')}</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ───────────── VAULT TAB ───────────── */}
          {openTab === 'vault' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="px-3 pt-2.5 pb-2 space-y-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
                  <input
                    type="text"
                    value={vaultSearch}
                    onChange={(e) => setVaultSearch(e.target.value)}
                    placeholder={tUi('board:libraryDock.searchSavedVaultHooksNotesScripts')}
                    className={`w-full pl-8 pr-3 py-1.5 rounded-xl border text-xs focus:outline-none ${inputClass}`}
                  />
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'saved', label: 'Saved' },
                      { id: 'hooks', label: 'Hooks' },
                      { id: 'notes', label: 'Notes' },
                      { id: 'scripts', label: 'Scripts' },
                    ] as const
                  ).map((f) => {
                    const active = vaultFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setVaultFilter(f.id)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#38bdf8]/18 text-[#38bdf8] border border-[#38bdf8]/40'
                            : isLightTheme
                              ? 'text-slate-600 hover:bg-slate-900/6 border border-transparent'
                              : 'text-zinc-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-3 space-y-1.5">
                {unifiedVaultEntries.length === 0 ? (
                  <div className="py-8 text-center text-xs opacity-60">{tUi('board:libraryDock.nothingSavedHereYetSaveHooks')}{' '}</div>
                ) : (
                  unifiedVaultEntries.slice(0, 40).map((entry) => (
                    <div
                      key={entry.id}
                      className={`rounded-xl border p-2.5 space-y-1.5 transition-colors ${subtleCardClass}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {entry.entryKind === 'note' ? (
                              <StickyNote className="w-3 h-3 text-sky-400 shrink-0" />
                            ) : entry.entryKind === 'script' ? (
                              <FileText className="w-3 h-3 text-cyan-400 shrink-0" />
                            ) : (
                              <Bookmark className="w-3 h-3 text-[#38bdf8] shrink-0" />
                            )}
                            <span className="text-xs font-semibold truncate">{entry.title}</span>
                          </div>
                          {entry.subtitle && (
                            <p className="text-[11px] opacity-65 line-clamp-2 mt-0.5 leading-snug">
                              {entry.subtitle}
                            </p>
                          )}
                        </div>
                        <span className="text-[10px] font-mono uppercase tracking-wider opacity-55 shrink-0">
                          {entry.badge}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (entry.entryKind === 'vault') {
                            onDropVaultItemToCanvas(entry.item);
                          } else if (entry.entryKind === 'note') {
                            onDropQuickNoteToCanvas(entry.note);
                          } else {
                            onDropScriptToCanvas(entry.script);
                          }
                          setOpenTab(null);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#38bdf8]/16 border border-[#38bdf8]/40 text-[#38bdf8] hover:bg-[#38bdf8]/26 cursor-pointer transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{tUi('board:libraryDock.addToCanvas')}</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ───────────── TEMPLATES TAB ───────────── */}
          {openTab === 'templates' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="px-3 pt-2.5 pb-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
                  <input
                    type="text"
                    value={templateSearch}
                    onChange={(e) => setTemplateSearch(e.target.value)}
                    placeholder={tUi('board:libraryDock.searchBoardTemplates')}
                    className={`w-full pl-8 pr-3 py-1.5 rounded-xl border text-xs focus:outline-none ${inputClass}`}
                  />
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-3 space-y-1.5">
                {filteredTemplates.length === 0 ? (
                  <div className="py-8 text-center text-xs opacity-60">{tUi('board:libraryDock.noTemplatesMatchYourSearch')}{' '}</div>
                ) : (
                  filteredTemplates.map(({ template, isCustom }) => (
                    <div
                      key={template.id}
                      className={`rounded-xl border p-2.5 space-y-1.5 transition-colors ${subtleCardClass}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{template.title}</div>
                          <div className="text-[10px] opacity-55 mt-0.5">
                            {template.category} · {template.formatLabel}
                          </div>
                          <p className="text-[11px] opacity-70 line-clamp-2 mt-1 leading-snug">
                            {template.description}
                          </p>
                        </div>
                        {isCustom && (
                          <button
                            type="button"
                            title={tUi('board:libraryDock.deleteCustomTemplate')}
                            onClick={() => onDeleteCustomTemplate(template.id)}
                            className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-rose-400/80 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onLaunchTemplate(template);
                          setOpenTab(null);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#38bdf8]/16 border border-[#38bdf8]/40 text-[#38bdf8] hover:bg-[#38bdf8]/26 cursor-pointer transition-colors"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>{tUi('board:libraryDock.useTemplate')}</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Right Floating Glass Library Pill */}
      <div
        role="tablist"
        aria-label={tUi('board:libraryDock.boardLibrary')}
        data-testid="aiboard-library-pill"
        className={`pointer-events-auto inline-flex items-center gap-0.5 xl:gap-1 p-1 xl:p-1.5 rounded-2xl border ${pillSurface}`}
      >
        {LIBRARY_TABS.map(({ id, label, Icon }) => {
          const isActive = openTab === id;
          const showLabelOnAll = isActive;
          const showLabelOnXl = !compact || isActive;
          return (
            <div key={id} className="relative group">
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-expanded={isActive}
                aria-label={label}
                title={label}
                data-testid={`aiboard-library-tab-${id}`}
                onClick={() => setOpenTab((cur) => (cur === id ? null : id))}
                className={`h-8 xl:h-9 rounded-xl inline-flex items-center justify-center gap-1 xl:gap-1.5 text-[11px] xl:text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  showLabelOnAll
                    ? 'px-2 xl:px-2.5'
                    : showLabelOnXl
                      ? 'w-8 px-0 xl:w-auto xl:px-2.5'
                      : 'w-8 xl:w-9 px-0'
                } ${
                  isActive
                    ? isLightTheme
                      ? 'bg-[#08090a] text-[#ffffff] font-semibold shadow-sm'
                      : 'bg-[#ffffff] border border-[#ffffff] text-[#08090a] font-semibold'
                    : isLightTheme
                      ? 'text-slate-600 hover:text-slate-950 hover:bg-slate-900/[0.05] border border-transparent'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.06] border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:scale-105" />
                {showLabelOnAll ? (
                  <span>{label}</span>
                ) : showLabelOnXl ? (
                  <span className="hidden xl:inline">{label}</span>
                ) : null}
              </button>

              {!showLabelOnAll && (
                <div
                  role="tooltip"
                  className={`pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-2.5 px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 border ${
                    showLabelOnXl ? 'xl:hidden' : ''
                  } ${pillSurface}`}
                >
                  {label}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
