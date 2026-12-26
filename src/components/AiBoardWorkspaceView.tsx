import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bookmark,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  FileText,
  Flame,
  Folder,
  FolderPlus,
  GripHorizontal,
  History,
  Instagram,
  Keyboard,
  LayoutGrid,
  LayoutList,
  LayoutTemplate,
  Library,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  MoreHorizontal,
  Pin,
  Plus,
  Radar,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Star,
  StickyNote,
  Sun,
  Terminal,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  AGENT_TUTORIAL_COURSES,
  BOARD_TEMPLATES,
  SLASH_PROMPTS,
  STARTER_STUDIO_POSTS,
  createStarterFiveStepAgentBoard,
} from '../data/aiBoardTemplates';
import type { PendingBoardImportRequest } from './BoardImportModal';
import { placeImportedNodeIntoExistingBoard } from '../utils/boardImportUtils';
import {
  AiBoard,
  AiBoardFolder,
  AiBoardNode,
  AiCustomSkill,
  BoardChatToolMode,
  BoardTemplate,
  BoardThemeMode,
  BoardWorkspaceSection,
  BrandProfile,
  CopilotSelectedContext,
  CreatorProfileData,
  MetaAdLibraryItem,
  ReadyProjectPayload,
  ReferenceVideoItem,
  SlashPromptItem,
  SocialPlatform,
  StudioPostProject,
  VaultItem,
} from '../types/aiBoard';
import {
  BrainstormSession,
  CalendarPlanItem,
  IdeaNote,
  ProductionFormat,
  ScriptBlueprint,
  VideoAnalysisResult,
} from '../types/script';
import type { TypedAgentScriptPayload } from '../utils/agentScriptPipelineUtils';
import type {
  CopilotNextMoveChip,
  PulseOutlierInsight,
} from '../utils/copilotAgentUtils';
import { CarouselDeck } from '../utils/carouselUtils';
import { buildWorkspaceMentionCatalog } from '../utils/workspaceMentionsUtils';
import {
  applyBoardArchiveToggle,
  applyBoardPinToggle,
  buildReferenceVideoPosterSvgDataUrl,
  computeAgentMomentum,
  convertBoardOutputToScriptBlueprint,
  createCustomTemplateFromBoard,
  createDedicatedBoardFromVaultItem,
  createDefaultGuidedBoard,
  exportBoardToMarkdown,
  instantiateBoardFromTemplate,
  recordBoardVersionSnapshot,
  resolveVideoEmbedInfo,
  resolveWorkspaceBrandName,
  restoreBoardVersionSnapshot,
  sortStrategyBoardsForSidebar,
} from '../utils/aiBoardUtils';
import { LAYER_CLASS } from '../utils/layerScale';
import { resolveFullscreenShortcutAction } from '../utils/viewportUtils';
import type {
  InstagramBoardSuggestion,
  InstagramDailyPulseState,
  InstagramPulseReminder,
  PulseTimelineWindow,
} from '../utils/instagramPulseUtils';
import { AgentDiscoveryPanels, type RightDockPanelKind } from './AgentDiscoveryPanels';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatShortDate } from '../i18n/formatters';
import {
  AgentGuidedTourOverlay,
  AgentHistoryDrawer,
  AgentNotesDrawer,
  AgentShortcutsModal,
} from './AgentHistoryNotesModal';
import {
  AgentMomentumModal,
  AgentQuickSwitcherModal,
  AgentShareModal,
} from './AgentModals';
import { AiBoardCanvas } from './AiBoardCanvas';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils';
import type { UpdatedBrainPreferencesPayload } from '../constants/brainPreferences';
import { AiBoardContentStudioView } from './AiBoardContentStudioView';
import { AiBoardFoldersWheel } from './AiBoardFoldersWheel';
import { AiBoardLibraryDock } from './AiBoardLibraryDock';
import { AiBoardPromptsView } from './AiBoardPromptsView';
import { AiBoardTemplatesView } from './AiBoardTemplatesView';
import { AiBoardVaultView } from './AiBoardVaultView';
import { AiBoardVideoDatabaseView } from './AiBoardVideoDatabaseView';
import { DailyInstagramPulsePanel } from './DailyInstagramPulsePanel';
import { FilmingModeModal } from './FilmingModeModal';
import { MobileSheet } from './layout/MobileSheet';
import { updateLiveWorkspaceState } from '../utils/ecosystemBus';
import type { DissectReelPayload, ReelWorkspaceTransferPayload } from '../types/reelsFeed';

import { buildUserStorageKey, getActiveStorageScope } from '../utils/scopedStorage';

function scopedBoardKey(suffix: string): string {
  const uid = getActiveStorageScope().userId;
  return uid ? buildUserStorageKey(uid, suffix) : `cutline_${suffix}_v1`;
}

const LS_CUSTOM_PROMPTS = () => scopedBoardKey('ai_board_custom_prompts');
const LS_PINNED_PROMPTS = () => scopedBoardKey('ai_board_pinned_prompts');
const LS_CUSTOM_TEMPLATES = () => scopedBoardKey('ai_board_custom_templates');
const LS_SCOUTED_VIDEOS = () => scopedBoardKey('ai_board_scouted_videos');
const LS_STUDIO_POSTS = () => scopedBoardKey('mr_agent_studio_posts');

function safeLoadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface AiBoardWorkspaceViewProps {
  brands: BrandProfile[];
  activeBrandId: string;
  boards: AiBoard[];
  activeBoardId: string;
  folders: AiBoardFolder[];
  vaultItems: VaultItem[];
  themeMode: BoardThemeMode;
  ultraEcoMode: boolean;
  scripts: ScriptBlueprint[];
  carouselDecks: CarouselDeck[];
  brainstormSessions?: BrainstormSession[];
  ideaNotes?: IdeaNote[];
  calendarTasks: CalendarPlanItem[];
  onChangeThemeMode: (mode: BoardThemeMode) => void;
  onSelectBrand: (brandId: string) => void;
  onSaveBrand: (brand: BrandProfile) => void;
  onDeleteBrand: (brandId: string) => void;
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: (board: AiBoard) => void;
  onUpdateBoard: (
    boardId: string,
    updater: (prev: AiBoard) => AiBoard,
    options?: { immediate?: boolean }
  ) => void;
  onDeleteBoard: (boardId: string) => void;
  onCreateFolder: (name: string) => void;
  onRenameFolder?: (folderId: string, nextName: string) => void;
  onDeleteFolder?: (folderId: string) => void;
  onAddVaultItem: (item: VaultItem) => void;
  onDeleteVaultItem: (id: string) => void;
  onSendToScriptStudio: (
    title: string,
    content: string,
    options?: {
      conversationContext?: string;
      readyProject?: ReadyProjectPayload;
      productionFormat?: ProductionFormat;
      sourceChatNodeId?: string;
      cameraGear?: string;
      typedScript?: TypedAgentScriptPayload;
    }
  ) => void | Promise<void>;
  onSelectedBoardNodeIdsChange?: (ids: string[]) => void;
  onSendToCarouselStudio: (title: string, content: string) => void;
  onScheduleCalendarPost: (params: { dateKey: string; title: string; notes: string }) => void;
  onRescheduleCalendarTask?: (taskId: string, nextDateKey: string) => void;
  onOpenExistingScript: (scriptId: string) => void;
  onOpenExistingCarousel: (deckId: string) => void;
  copilotOpen?: boolean;
  onToggleCopilot?: () => void;
  onSelectCopilotContext?: (ctx: CopilotSelectedContext) => void;
  onAskCopilotAboutBlueprint?: (node: AiBoardNode) => void;
  onActiveSectionChange?: (sectionLabel: string) => void;
  customSkills?: AiCustomSkill[];
  activeSkillId?: string | null;
  onSelectSkill?: (skillId: string | null) => void;
  onOpenSkillTrainer?: () => void;
  igPulseState?: InstagramDailyPulseState;
  isSyncingIgPulse?: boolean;
  igPulseError?: string | null;
  onChangeIgPulseUrl?: (nextUrl: string) => void;
  onToggleIgPulseAutoSync?: (enabled: boolean) => void;
  onChangeIgPulseTimelineWindow?: (timelineWindow: PulseTimelineWindow) => void;
  onSyncIgPulseNow?: (overrideUrl?: string, options?: { forceRefresh?: boolean }) => Promise<void>;
  onScheduleIgPulseReminder?: (reminder: InstagramPulseReminder) => void;
  onScheduleAllIgPulseReminders?: (reminders: InstagramPulseReminder[]) => void;
  onDropIgPulseSuggestion?: (suggestion: InstagramBoardSuggestion) => void;
  onDropAllIgPulseSuggestions?: (suggestions: InstagramBoardSuggestion[]) => void;
  onUpdateIgPostVerifiedViews?: (shortcode: string, exactViews: number | null) => void;
  onApplyBulkVerifiedViews?: (viewsMap: Record<string, number>) => void;
  savedAnalyses?: VideoAnalysisResult[];
  onTriggerPulseOutlierAction?: (chip: CopilotNextMoveChip) => void;
  onDissectOutlierInsight?: (insight: PulseOutlierInsight) => void;
  customPrompts?: SlashPromptItem[];
  onSaveCustomPrompt?: (prompt: SlashPromptItem) => void;
  onDeleteCustomPrompt?: (id: string) => void;
  externalPendingPrompt?: { text: string; toolMode?: BoardChatToolMode; id: number } | null;
  onConsumeExternalPendingPrompt?: () => void;
  activeSection?: BoardWorkspaceSection;
  onChangeSection?: (section: BoardWorkspaceSection) => void;
  customTemplates?: BoardTemplate[];
  onSaveCustomTemplate?: (tpl: BoardTemplate) => void;
  onDeleteCustomTemplate?: (id: string) => void;
  studioPosts?: StudioPostProject[];
  onSaveStudioPost?: (post: StudioPostProject) => void;
  onUpdateStudioPostStatus?: (id: string, status: StudioPostProject['status']) => void;
  onDeleteStudioPost?: (id: string) => void;
  scoutedVideos?: ReferenceVideoItem[];
  onChangeScoutedVideos?: React.Dispatch<React.SetStateAction<ReferenceVideoItem[]>>;
  onRequestBoardImport?: (req: PendingBoardImportRequest) => void;
  externalFocusNodeRequest?: { nodeId: string; id: number } | null;
  cameraGear?: string;
  onStartFilmingFromReadyPost?: (readyProject: ReadyProjectPayload) => void;
  onDissectReelIntoScript?: (payload: DissectReelPayload) => void;
  onSendReelToVideoAnalyzer?: (payload: ReelWorkspaceTransferPayload) => void;
  onSendReelToBoardAgent?: (payload: ReelWorkspaceTransferPayload) => void;
  externalMobileTabRequest?: { tab: 'canvas' | 'sources' | 'chat'; id: number } | null;
  onConsumeExternalMobileTabRequest?: () => void;
  renderEmbeddedAgentChat?: () => React.ReactNode;
  desktopAgentOpen?: boolean;
  onChangeDesktopAgentOpen?: (next: boolean) => void;
  userDisplayName?: string | null;
  onOpenContentStudio?: (seed?: { title: string; content: string }) => void;
  onRetryInspirationAnalysis?: () => void;
  activeProfileId?: string;
  activeProfileName?: string;
  activePersonalization?: CreatorPersonalization | null;
  creatorMemory?: CreatorMemoryStore | null;
  onApplyBrainPreferencesUpdate?: (
    profileId: string,
    updated: UpdatedBrainPreferencesPayload
  ) => void;
}

export const AiBoardWorkspaceView: React.FC<AiBoardWorkspaceViewProps> = ({
  brands,
  activeBrandId,
  boards,
  activeBoardId,
  folders,
  vaultItems,
  themeMode,
  ultraEcoMode,
  scripts,
  carouselDecks,
  brainstormSessions = [],
  ideaNotes = [],
  calendarTasks,
  onChangeThemeMode,
  onSelectBrand,
  onSaveBrand,
  onDeleteBrand,
  onSelectBoard,
  onCreateBoard,
  onUpdateBoard,
  onDeleteBoard,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onAddVaultItem,
  onDeleteVaultItem,
  onSendToScriptStudio,
  onSelectedBoardNodeIdsChange,
  onSendToCarouselStudio,
  onScheduleCalendarPost,
  onRescheduleCalendarTask,
  onOpenExistingScript,
  onOpenExistingCarousel,
  copilotOpen = false,
  onToggleCopilot,
  onSelectCopilotContext,
  onAskCopilotAboutBlueprint,
  onActiveSectionChange,
  customSkills = [],
  activeSkillId = null,
  onSelectSkill,
  onOpenSkillTrainer,
  igPulseState,
  isSyncingIgPulse = false,
  igPulseError = null,
  onChangeIgPulseUrl,
  onToggleIgPulseAutoSync,
  onChangeIgPulseTimelineWindow,
  onSyncIgPulseNow,
  onScheduleIgPulseReminder,
  onScheduleAllIgPulseReminders,
  onDropIgPulseSuggestion,
  onDropAllIgPulseSuggestions,
  onUpdateIgPostVerifiedViews,
  onApplyBulkVerifiedViews,
  savedAnalyses = [],
  onTriggerPulseOutlierAction,
  onDissectOutlierInsight,
  customPrompts: externalCustomPrompts,
  onSaveCustomPrompt: externalSaveCustomPrompt,
  onDeleteCustomPrompt: externalDeleteCustomPrompt,
  externalPendingPrompt = null,
  onConsumeExternalPendingPrompt,
  activeSection: externalActiveSection,
  onChangeSection: externalChangeSection,
  customTemplates: externalCustomTemplates,
  onSaveCustomTemplate: externalSaveCustomTemplate,
  onDeleteCustomTemplate: externalDeleteCustomTemplate,
  studioPosts: externalStudioPosts,
  onSaveStudioPost: externalSaveStudioPost,
  onUpdateStudioPostStatus: externalUpdateStudioPostStatus,
  onDeleteStudioPost: externalDeleteStudioPost,
  scoutedVideos: externalScoutedVideos,
  onChangeScoutedVideos: externalSetScoutedVideos,
  onRequestBoardImport,
  externalFocusNodeRequest,
  cameraGear,
  onStartFilmingFromReadyPost,
  onDissectReelIntoScript,
  onSendReelToVideoAnalyzer,
  onSendReelToBoardAgent,
  externalMobileTabRequest = null,
  onConsumeExternalMobileTabRequest,
  renderEmbeddedAgentChat,
  desktopAgentOpen: controlledDesktopAgentOpen,
  onChangeDesktopAgentOpen,
  userDisplayName = null,
  onOpenContentStudio,
  onRetryInspirationAnalysis,
  activeProfileId,
  activeProfileName,
  activePersonalization,
  creatorMemory,
  onApplyBrainPreferencesUpdate,
}) => {
  useRequireNamespace('board');
  const { t: tUi } = useLanguage();
  const { language } = useLanguage();
  const [localSection, setLocalSection] = useState<BoardWorkspaceSection>('canvas');
  const rawSection = externalActiveSection ?? localSection;
  const section: BoardWorkspaceSection =
    (rawSection as string) === 'brands' ? 'boards' : rawSection;
  const setSection = (nextSec: BoardWorkspaceSection) => {
    const safeSec: BoardWorkspaceSection =
      (nextSec as string) === 'brands' ? 'boards' : nextSec;
    if (externalChangeSection) {
      externalChangeSection(safeSec);
    } else {
      setLocalSection(safeSec);
    }
  };
  const [isMdViewport, setIsMdViewport] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 768
  );
  const [internalDesktopAgentOpen, setInternalDesktopAgentOpen] = useState<boolean>(false);
  const desktopAgentOpen =
    controlledDesktopAgentOpen !== undefined
      ? controlledDesktopAgentOpen
      : internalDesktopAgentOpen;
  const setDesktopAgentOpen = (updater: boolean | ((prev: boolean) => boolean)) => {
    const nextValue =
      typeof updater === 'function' ? updater(desktopAgentOpen) : updater;
    if (onChangeDesktopAgentOpen) {
      onChangeDesktopAgentOpen(nextValue);
    } else {
      setInternalDesktopAgentOpen(nextValue);
    }
  };
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setIsMdViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    if (externalMobileTabRequest?.tab === 'chat') {
      if (onChangeDesktopAgentOpen) {
        onChangeDesktopAgentOpen(true);
      } else {
        setInternalDesktopAgentOpen(true);
      }
    }
  }, [externalMobileTabRequest, onChangeDesktopAgentOpen]);
  const [sidebarCollapsed] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [functionsExpanded, setFunctionsExpanded] = useState(true);
  const functionsSwipeStartYRef = useRef<number | null>(null);
  const swipeHandledRef = useRef(false);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const handleFunctionsSwipeStart = (clientY: number) => {
    functionsSwipeStartYRef.current = clientY;
    swipeHandledRef.current = false;
  };
  const handleFunctionsSwipeEnd = (clientY: number) => {
    const startY = functionsSwipeStartYRef.current;
    functionsSwipeStartYRef.current = null;
    if (startY === null) return;
    const deltaY = clientY - startY;
    if (deltaY <= -20) {
      swipeHandledRef.current = true;
      setFunctionsExpanded(false);
    } else if (deltaY >= 20) {
      swipeHandledRef.current = true;
      setFunctionsExpanded(true);
    }
  };
  const handleFunctionsToggleClick = () => {
    if (swipeHandledRef.current) {
      swipeHandledRef.current = false;
      return;
    }
    setFunctionsExpanded((v) => !v);
  };
  const [repurposeSeed, setRepurposeSeed] = useState<{ title: string; content: string } | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<{
    text: string;
    toolMode?: BoardChatToolMode;
    id: number;
  } | null>(null);

  // Floating board menus, drawers, modals & discovery state
  const [rightDockPanel, setRightDockPanel] = useState<RightDockPanelKind | null>(null);
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [guidedTourOpen, setGuidedTourOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [momentumOpen, setMomentumOpen] = useState(false);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [floatingOverflowOpen, setFloatingOverflowOpen] = useState(false);
  const [canvasSearchToggleReq, setCanvasSearchToggleReq] = useState(0);
  const floatingOverflowRef = useRef<HTMLDivElement | null>(null);
  const [focusNodeRequest, setFocusNodeRequest] = useState<{ nodeId: string; id: number } | null>(null);
  useEffect(() => {
    if (externalFocusNodeRequest) {
      setFocusNodeRequest(externalFocusNodeRequest);
    }
  }, [externalFocusNodeRequest]);
  const [hasUsedDiscovery, setHasUsedDiscovery] = useState(false);
  const [hasSharedBoard, setHasSharedBoard] = useState(false);
  const [teleprompterDraft, setTeleprompterDraft] = useState<ScriptBlueprint | null>(null);
  const [mobileBoardActionsOpen, setMobileBoardActionsOpen] = useState(false);
  const [mobileLibrarySheetOpen, setMobileLibrarySheetOpen] = useState(false);
  const [mobileLibraryTab, setMobileLibraryTab] = useState<
    'vault' | 'notes' | 'scripts' | 'prompts' | 'templates'
  >('vault');
  const [mobileLibrarySearch, setMobileLibrarySearch] = useState('');
  const [mobileBoardItemActionTarget, setMobileBoardItemActionTarget] = useState<AiBoard | null>(
    null
  );

  // Sync open Mobile OS sheets to liveSurfaceContext for Brain V2 & Wave 1 parity
  useEffect(() => {
    if (isMdViewport) return;
    const openSheet = mobileBoardActionsOpen
      ? 'board-actions'
      : mobileLibrarySheetOpen
        ? 'board-library'
        : null;
    updateLiveWorkspaceState({ openMobileSheet: openSheet });
  }, [isMdViewport, mobileBoardActionsOpen, mobileLibrarySheetOpen]);

  const runMobileBoardAction = (action: () => void) => {
    setMobileBoardActionsOpen(false);
    action();
  };

  // Close floating board menus on outside click
  useEffect(() => {
    if (!floatingOverflowOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        floatingOverflowRef.current &&
        target &&
        !floatingOverflowRef.current.contains(target)
      ) {
        setFloatingOverflowOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [floatingOverflowOpen]);

  // Boards Dashboard controls
  const [boardsSearchQuery, setBoardsSearchQuery] = useState('');
  const [boardsFilter, setBoardsFilter] = useState<'all' | 'pinned' | 'archived'>('all');
  const [boardsLayout, setBoardsLayout] = useState<'grid' | 'list'>('grid');
  const [showLearnRow, setShowLearnRow] = useState(true);
  const [isBoardFullscreen, setIsBoardFullscreen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const blocked =
        shortcutsOpen ||
        shareModalOpen ||
        quickSwitcherOpen ||
        momentumOpen ||
        guidedTourOpen ||
        Boolean(teleprompterDraft);
      const action = resolveFullscreenShortcutAction(
        {
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          targetTagName: target?.tagName,
          targetIsContentEditable: target?.isContentEditable,
        },
        isBoardFullscreen,
        blocked
      );
      if (event.key === 'Escape' && mobileSidebarOpen) {
        event.preventDefault();
        setMobileSidebarOpen(false);
        return;
      }
      if (action === 'enter') {
        event.preventDefault();
        setIsBoardFullscreen(true);
      } else if (action === 'exit') {
        event.preventDefault();
        setIsBoardFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isBoardFullscreen,
    mobileSidebarOpen,
    shortcutsOpen,
    shareModalOpen,
    quickSwitcherOpen,
    momentumOpen,
    guidedTourOpen,
    teleprompterDraft,
  ]);

  useEffect(() => {
    if (!externalPendingPrompt) return;
    setPendingPrompt(externalPendingPrompt);
    setSection('canvas');
    onConsumeExternalPendingPrompt?.();
  }, [externalPendingPrompt, onConsumeExternalPendingPrompt]);

  // Persisted library + Studio Posts
  const [localCustomPrompts, setLocalCustomPrompts] = useState<SlashPromptItem[]>(() =>
    safeLoadJson<SlashPromptItem[]>(LS_CUSTOM_PROMPTS(), [])
  );
  const customPrompts = externalCustomPrompts ?? localCustomPrompts;
  const setCustomPrompts = (updater: (prev: SlashPromptItem[]) => SlashPromptItem[]) => {
    setLocalCustomPrompts((prev) => updater(prev));
  };
  const [pinnedPromptIds, setPinnedPromptIds] = useState<string[]>(() =>
    safeLoadJson<string[]>(LS_PINNED_PROMPTS(), [])
  );
  const [localCustomTemplates, setLocalCustomTemplates] = useState<BoardTemplate[]>(() =>
    safeLoadJson<BoardTemplate[]>(LS_CUSTOM_TEMPLATES(), [])
  );
  const customTemplates = externalCustomTemplates ?? localCustomTemplates;
  const saveCustomTemplate = (tpl: BoardTemplate) => {
    if (externalSaveCustomTemplate) {
      externalSaveCustomTemplate(tpl);
    } else {
      setLocalCustomTemplates((prev) => [tpl, ...prev.filter((p) => p.id !== tpl.id)]);
    }
  };
  const deleteCustomTemplate = (id: string) => {
    if (externalDeleteCustomTemplate) {
      externalDeleteCustomTemplate(id);
    } else {
      setLocalCustomTemplates((prev) => prev.filter((t) => t.id !== id));
    }
  };
  const [localScoutedVideos, setLocalScoutedVideos] = useState<ReferenceVideoItem[]>(() =>
    safeLoadJson<ReferenceVideoItem[]>(LS_SCOUTED_VIDEOS(), [])
  );
  const scoutedVideos = externalScoutedVideos ?? localScoutedVideos;
  const setScoutedVideos = externalSetScoutedVideos ?? setLocalScoutedVideos;
  const [localStudioPosts, setLocalStudioPosts] = useState<StudioPostProject[]>(() =>
    safeLoadJson<StudioPostProject[]>(LS_STUDIO_POSTS(), [])
  );
  const studioPosts = externalStudioPosts ?? localStudioPosts;
  const saveStudioPost = (post: StudioPostProject) => {
    if (externalSaveStudioPost) {
      externalSaveStudioPost(post);
    } else {
      setLocalStudioPosts((prev) => [post, ...prev.filter((p) => p.id !== post.id)]);
    }
  };
  const updateStudioPostStatus = (id: string, status: StudioPostProject['status']) => {
    if (externalUpdateStudioPostStatus) {
      externalUpdateStudioPostStatus(id, status);
    } else {
      setLocalStudioPosts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, status, updatedAt: new Date().toISOString() } : p))
      );
    }
  };
  const deleteStudioPost = (id: string) => {
    if (externalDeleteStudioPost) {
      externalDeleteStudioPost(id);
    } else {
      setLocalStudioPosts((prev) => prev.filter((p) => p.id !== id));
    }
  };

  useEffect(() => {
    if (externalCustomPrompts) return;
    try {
      localStorage.setItem(LS_CUSTOM_PROMPTS(), JSON.stringify(localCustomPrompts));
    } catch {
      // ignore storage quota
    }
  }, [externalCustomPrompts, localCustomPrompts]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_PINNED_PROMPTS(), JSON.stringify(pinnedPromptIds));
    } catch {
      // ignore storage quota
    }
  }, [pinnedPromptIds]);

  useEffect(() => {
    if (externalCustomTemplates) return;
    try {
      localStorage.setItem(LS_CUSTOM_TEMPLATES(), JSON.stringify(localCustomTemplates));
    } catch {
      // ignore storage quota
    }
  }, [externalCustomTemplates, localCustomTemplates]);

  useEffect(() => {
    if (externalScoutedVideos) return;
    try {
      localStorage.setItem(LS_SCOUTED_VIDEOS(), JSON.stringify(localScoutedVideos.slice(0, 60)));
    } catch {
      // ignore storage quota
    }
  }, [externalScoutedVideos, localScoutedVideos]);

  useEffect(() => {
    if (externalStudioPosts) return;
    try {
      localStorage.setItem(LS_STUDIO_POSTS(), JSON.stringify(localStudioPosts.slice(0, 80)));
    } catch {
      // ignore storage quota
    }
  }, [externalStudioPosts, localStudioPosts]);

  const activeBrand: BrandProfile = useMemo(
    () =>
      brands.find((b) => b.id === activeBrandId) ||
      brands[0] || {
        id: activeBrandId || 'brand-workspace',
        name: userDisplayName?.trim() || 'My Workspace',
        handle: '@creator',
        niche: 'Short-form content',
        avatarColor: '#38bdf8',
        socialLinks: {},
        voiceSummary: '',
        toneAttributes: [],
        speakingStyle: '',
        topPhrases: [],
        targetAudience: '',
        coreOffer: '',
        avoidRules: [],
        sampleScripts: [],
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString(),
      },
    [brands, activeBrandId, userDisplayName]
  );

  const resolvedBrandName = useMemo(
    () => resolveWorkspaceBrandName(activeBrand?.name, userDisplayName),
    [activeBrand?.name, userDisplayName]
  );

  const activeBoards = useMemo(() => boards.filter((b) => !b.deletedAt), [boards]);
  const trashedBoards = useMemo(() => boards.filter((b) => Boolean(b.deletedAt)), [boards]);

  const activeBoard = useMemo(
    () =>
      activeBoards.find((b) => b.id === activeBoardId) ||
      activeBoards[0] ||
      boards[0],
    [activeBoards, boards, activeBoardId]
  );

  const momentum = useMemo(
    () =>
      computeAgentMomentum({
        boards: activeBoards,
        vaultItems,
        studioPosts,
        hasUsedDiscovery,
        hasShared: hasSharedBoard,
      }),
    [activeBoards, vaultItems, studioPosts, hasUsedDiscovery, hasSharedBoard]
  );

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 2600);
  };

  // Global workspace shortcuts (Cmd/Ctrl + K Quick Switcher, ? Shortcuts, N Notes, D Discover)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditing =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;

      if (isMod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSwitcherOpen((o) => !o);
        return;
      }

      if (isEditing) return;

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      } else if (e.key.toLowerCase() === 'd' && !isMod && section === 'canvas') {
        e.preventDefault();
        setHasUsedDiscovery(true);
        setRightDockPanel((cur) => (cur === 'discover' ? null : 'discover'));
      } else if (e.key.toLowerCase() === 'n' && !isMod && section === 'canvas') {
        e.preventDefault();
        setHistoryDrawerOpen(false);
        setRightDockPanel(null);
        setNotesDrawerOpen((o) => !o);
      } else if (e.key === 'Escape') {
        setQuickSwitcherOpen(false);
        setShortcutsOpen(false);
        setNotesDrawerOpen(false);
        setHistoryDrawerOpen(false);
        setRightDockPanel(null);
        setFloatingOverflowOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [section]);

  const handleCreateBlankBoard = (folderId?: string) => {
    const newBoard = createDefaultGuidedBoard({
      brand: activeBrand,
      boardCount: activeBoards.length + 1,
      folderId,
    });
    onCreateBoard(newBoard);
    setSection('canvas');
    setMobileSidebarOpen(false);
    showToast(`Created "${newBoard.title}" with Inspiration + My Business`);
  };

  const handleLaunchFiveStepSystem = () => {
    const starter = createStarterFiveStepAgentBoard(
      resolvedBrandName,
      activeBrand?.id || 'brand-ottercrew'
    );
    onCreateBoard(starter);
    setSection('canvas');
    setMobileSidebarOpen(false);
    showToast('Launched 5-Step Short-Form Content System');
  };

  const handleLaunchTemplate = (tpl: BoardTemplate) => {
    const created = instantiateBoardFromTemplate({
      template: tpl,
      brandId: activeBrand.id,
      folderId: selectedFolderId || undefined,
    });
    onCreateBoard(created);
    setSection('canvas');
    showToast(`Launched template: ${tpl.title}`);
  };

  const handleSaveBoardAsTemplate = () => {
    if (!activeBoard) return;
    const tpl = createCustomTemplateFromBoard(activeBoard);
    saveCustomTemplate(tpl);
    showToast(`Saved "${tpl.title}" to Custom Templates`);
  };

  const computeGroupDropLayout = (
    prev: AiBoard,
    cardHeight: number
  ): {
    spawnX: number;
    spawnY: number;
    nextGroups: AiBoard['groups'];
    nextEdges: AiBoard['edges'];
  } => {
    const inspGroup =
      prev.groups.find((g) => g.title.toLowerCase().includes('inspir')) || prev.groups[0];
    if (!inspGroup) {
      return {
        spawnX: 80,
        spawnY: 120 + (prev.nodes.length % 4) * 32,
        nextGroups: prev.groups,
        nextEdges: prev.edges,
      };
    }
    const members = prev.nodes.filter((n) => {
      if (n.kind === 'chat') return false;
      const cx = n.x + n.width / 2;
      const cy = n.y + n.height / 2;
      return (
        cx >= inspGroup.x &&
        cx <= inspGroup.x + inspGroup.width &&
        cy >= inspGroup.y &&
        cy <= inspGroup.y + inspGroup.height
      );
    });
    const maxBottom = members.reduce((m, n) => Math.max(m, n.y + n.height), inspGroup.y + 60);
    const spawnX = inspGroup.x + 20;
    const spawnY = members.length > 0 ? maxBottom + 18 : inspGroup.y + 72;
    const requiredHeight = Math.max(inspGroup.height, spawnY + cardHeight + 24 - inspGroup.y);
    const nextGroups = prev.groups.map((g) =>
      g.id === inspGroup.id ? { ...g, height: requiredHeight } : g
    );

    let nextEdges = prev.edges;
    const primaryChat = prev.nodes.find((n) => n.kind === 'chat');
    if (primaryChat) {
      const alreadyWired = prev.edges.some(
        (e) =>
          e.sourceType === 'group' &&
          e.sourceId === inspGroup.id &&
          e.targetId === primaryChat.id
      );
      if (!alreadyWired) {
        nextEdges = [
          ...prev.edges,
          {
            id: `edge-auto-${Date.now()}`,
            sourceId: inspGroup.id,
            sourceType: 'group',
            targetId: primaryChat.id,
            label: inspGroup.title || 'Inspiration',
          },
        ];
      }
    }

    return { spawnX, spawnY, nextGroups, nextEdges };
  };

  const handleDropStudioItemToBoard = (payload: {
    title: string;
    content: string;
    kind: 'note' | 'output' | 'carousel' | 'calendar';
  }) => {
    const nodeSpec = {
      kind: (payload.kind === 'output' ? 'output' : 'note') as AiBoardNode['kind'],
      title: payload.title,
      content: payload.content,
      width: 340,
      height: 220,
      accentColor: '#38bdf8',
    };
    if (onRequestBoardImport) {
      onRequestBoardImport({ sourceLabel: 'Studio', nodeSpec });
      return;
    }
    if (!activeBoard) return;
    let placedNodeId = '';
    onUpdateBoard(activeBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, nodeSpec);
      placedNodeId = placed.importedNodeId;
      return placed.board;
    });
    if (placedNodeId) setFocusNodeRequest({ nodeId: placedNodeId, id: Date.now() });
    showToast(`Added "${payload.title}" to board`);
  };

  const handleDropCreatorProfileFromDock = (
    creator: CreatorProfileData,
    title: string,
    sourceUrl: string
  ) => {
    if (!activeBoard) return;
    const nowIso = new Date().toISOString();
    let placedNodeId = '';
    onUpdateBoard(activeBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, {
        kind: 'creator-profile',
        title,
        content: creator.posts.map((p) => `${p.title} (${p.viewsLabel}, ${p.outlierMultiplier})`).join('\n'),
        platform: creator.platform,
        sourceUrl,
        width: 350,
        height: 290,
        accentColor: '#38bdf8',
      });
      placedNodeId = placed.importedNodeId;
      return {
        ...placed.board,
        updatedAt: nowIso,
        nodes: placed.board.nodes.map((n) =>
          n.id === placed.importedNodeId ? { ...n, creatorProfileData: creator } : n
        ),
      };
    });
    if (placedNodeId) setFocusNodeRequest({ nodeId: placedNodeId, id: Date.now() });
    setHasUsedDiscovery(true);
    showToast(`Added creator tracker ${creator.handle} to board`);
  };

  const handleDropTopPostFromDock = (post: {
    title: string;
    content: string;
    platform: SocialPlatform;
    sourceUrl?: string;
  }) => {
    const nodeSpec = {
      kind: 'link' as const,
      title: post.title,
      content: post.content,
      platform: post.platform,
      ...(post.sourceUrl ? { sourceUrl: post.sourceUrl } : {}),
      width: 345,
      height: 230,
      accentColor: '#38bdf8',
    };
    if (onRequestBoardImport) {
      onRequestBoardImport({ sourceLabel: 'Discovery', nodeSpec });
      setHasUsedDiscovery(true);
      return;
    }
    if (!activeBoard) return;
    let placedNodeId = '';
    onUpdateBoard(activeBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, nodeSpec);
      placedNodeId = placed.importedNodeId;
      return placed.board;
    });
    if (placedNodeId) setFocusNodeRequest({ nodeId: placedNodeId, id: Date.now() });
    setHasUsedDiscovery(true);
    showToast(`Added "${post.title}" to board`);
  };

  const handleDropMetaAdFromDock = (ad: MetaAdLibraryItem) => {
    const nodeSpec = {
      kind: 'link' as const,
      title: `${ad.brandName}: ${ad.headline}`,
      content: `${ad.primaryText}\n\nHook Angle: ${ad.hookAngle}\nWhy It Converts: ${ad.whyItConverts}\nCTA: ${ad.ctaLabel}`,
      platform: ad.platform,
      ...(ad.landingUrl ? { sourceUrl: ad.landingUrl } : {}),
      highlights: [ad.hookAngle, ad.whyItConverts, `${ad.activeDays}d active`],
      width: 350,
      height: 240,
      accentColor: '#38bdf8',
    };
    if (onRequestBoardImport) {
      onRequestBoardImport({ sourceLabel: 'Ad Library', nodeSpec });
      setHasUsedDiscovery(true);
      return;
    }
    if (!activeBoard) return;
    let placedNodeId = '';
    onUpdateBoard(activeBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, nodeSpec);
      placedNodeId = placed.importedNodeId;
      return placed.board;
    });
    if (placedNodeId) setFocusNodeRequest({ nodeId: placedNodeId, id: Date.now() });
    setHasUsedDiscovery(true);
    showToast(`Added "${ad.headline}" to board`);
  };

  const handleDropVideoOnBoard = (video: ReferenceVideoItem, openChatWithRemix = false) => {
    const embedInfo = resolveVideoEmbedInfo(video.sourceUrl);
    const liveThumb = video.thumbnailUrl || embedInfo.thumbnailUrl;
    const posterDataUrl = buildReferenceVideoPosterSvgDataUrl(video);
    const body = [
      `Creator: ${video.creatorHandle} (${video.platform} · ${video.formatStyle})`,
      `0-3s Hook: ${video.openingHook}`,
      `Visual Formula: ${video.visualFormula}`,
      `Why It Trends: ${video.whyItTrends}`,
      `${activeBrand.name} Voice Fit: ${video.voiceFitReason}`,
      `Remake Blueprint:\n${video.remakeBlueprint}`,
    ].join('\n\n');

    const nodeSpec = {
      kind: 'link' as const,
      title: video.title,
      content: body,
      platform: video.platform,
      creatorHandle: video.creatorHandle,
      ...(video.sourceUrl ? { sourceUrl: video.sourceUrl } : {}),
      ...(liveThumb ? { thumbnailUrl: liveThumb } : { imageDataUrl: posterDataUrl }),
      ...(video.viewsLabel ? { viewsLabel: video.viewsLabel } : {}),
      highlights: [video.openingHook, video.visualFormula, video.voiceFitReason].filter(Boolean),
      width: 355,
      height: 300,
      accentColor: '#38bdf8',
    };

    if (!openChatWithRemix && onRequestBoardImport) {
      onRequestBoardImport({
        sourceLabel: 'Video Radar',
        nodeSpec,
        defaultBoardTitle: video.title,
      });
      return;
    }

    if (!activeBoard) return;
    let placedNodeId = '';
    onUpdateBoard(activeBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, nodeSpec);
      placedNodeId = placed.importedNodeId;
      return placed.board;
    });
    if (placedNodeId) setFocusNodeRequest({ nodeId: placedNodeId, id: Date.now() });

    if (openChatWithRemix) {
      setPendingPrompt({
        id: Date.now(),
        toolMode: 'short-script',
        text: `Remix the reference video "${video.title}" (${video.creatorHandle}) into a shot-by-shot ${video.formatStyle} script strictly in ${activeBrand.name}'s Brand Voice DNA. Keep the retention structure ("${video.visualFormula}") and deliver a fresh 0-3s visual+spoken hook, beat-by-beat shots, and closing CTA.`,
      });
      setSection('canvas');
    }

    showToast(
      openChatWithRemix
        ? `Wired "${video.title}" into YouTuMax Agent Chat`
        : `Added "${video.title}" to board`
    );
  };

  const handleTurnVideoIntoScript = (video: ReferenceVideoItem) => {
    const content = [
      `REFERENCE VIDEO: ${video.title} (${video.creatorHandle})`,
      video.sourceUrl ? `URL: ${video.sourceUrl}` : '',
      `\n0-3S OPENING HOOK:\n${video.openingHook}`,
      `\nVISUAL & PACING FORMULA:\n${video.visualFormula}`,
      `\nWHY THIS FITS ${activeBrand.name.toUpperCase()}:\n${video.voiceFitReason}`,
      `\nREMAKE BLUEPRINT:\n${video.remakeBlueprint}`,
    ]
      .filter(Boolean)
      .join('\n');
    onSendToScriptStudio(`${video.title} (${activeBrand.name} Remake)`, content);
  };

  const handleDropVaultItemOnBoard = (item: VaultItem) => {
    const nodeSpec = {
      kind: (item.sourceUrl ? 'link' : 'note') as AiBoardNode['kind'],
      title: item.title,
      content: `${item.content}${item.whyItWorks ? `\n\nWhy it works: ${item.whyItWorks}` : ''}`,
      platform: item.platform,
      ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
      width: 345,
      height: 220,
      accentColor: '#38bdf8',
    };
    if (onRequestBoardImport) {
      onRequestBoardImport({
        sourceLabel: 'Saved Vault',
        nodeSpec,
        defaultBoardTitle: item.title,
      });
      return;
    }
    if (!activeBoard) return;
    let placedNodeId = '';
    onUpdateBoard(activeBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, nodeSpec);
      placedNodeId = placed.importedNodeId;
      return placed.board;
    });
    if (placedNodeId) setFocusNodeRequest({ nodeId: placedNodeId, id: Date.now() });
    setSection('canvas');
    showToast(`Added "${item.title}" to board`);
  };

  const handleOpenVaultItemAsDedicatedBoard = (item: VaultItem) => {
    const dedicated = createDedicatedBoardFromVaultItem({
      item,
      brand: activeBrand,
      folderId: selectedFolderId || undefined,
    });
    onCreateBoard(dedicated);
    setSection('canvas');
    showToast(`Opened dedicated board for "${item.title}"`);
  };

  const handleQuickSaveToVault = (params: {
    title: string;
    content: string;
    kind: 'video' | 'hook' | 'script' | 'carousel' | 'note' | 'group';
    sourceUrl?: string;
    platform?: VaultItem['platform'];
  }) => {
    const nowIso = new Date().toISOString();
    onAddVaultItem({
      id: `vault-${Date.now()}`,
      brandId: activeBrand.id,
      kind: params.kind,
      title: params.title || 'Saved Board Item',
      platform: params.platform || 'other',
      ...(params.sourceUrl ? { sourceUrl: params.sourceUrl } : {}),
      creatorHandle: activeBrand.handle,
      content: params.content,
      whyItWorks: `Saved from ${activeBoard?.title || 'YouTuMax Agent'}`,
      tags: [params.kind, activeBrand.name.toLowerCase()],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    showToast('Saved to Swipe Vault');
  };

  const handleOpenTeleprompter = (title: string, content: string) => {
    const bp = convertBoardOutputToScriptBlueprint({
      title: title || 'Teleprompter Script',
      content: content || title || 'Ready to record.',
      brandName: activeBrand?.name || 'YouTuMax',
    });
    setTeleprompterDraft(bp);
  };

  const handleRunPromptInChat = (prompt: SlashPromptItem) => {
    setPendingPrompt({
      id: Date.now(),
      text: prompt.promptText,
      toolMode: prompt.toolMode,
    });
    setSection('canvas');
    setDesktopAgentOpen(true);
    showToast(`Loaded /${prompt.command} in AI Agent`);
  };

  const handleAddPromptAsCanvasNode = (prompt: SlashPromptItem) => {
    if (!activeBoard) return;
    let placedNodeId = '';
    onUpdateBoard(activeBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, {
        kind: 'note',
        title: `/${prompt.command} · ${prompt.label}`,
        content: prompt.promptText,
        width: 340,
        height: 210,
        accentColor: '#38bdf8',
      });
      placedNodeId = placed.importedNodeId;
      return placed.board;
    });
    if (placedNodeId) setFocusNodeRequest({ nodeId: placedNodeId, id: Date.now() });
    setSection('canvas');
    showToast(`Added /${prompt.command} card to canvas`);
  };

  const handleDropQuickNoteToBoard = (note: IdeaNote) => {
    if (!activeBoard) return;
    let placedNodeId = '';
    onUpdateBoard(activeBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, {
        kind: 'note',
        title: note.title || 'Quick Note',
        content: note.content || '',
        width: 330,
        height: 210,
        accentColor: '#38bdf8',
      });
      placedNodeId = placed.importedNodeId;
      return placed.board;
    });
    if (placedNodeId) setFocusNodeRequest({ nodeId: placedNodeId, id: Date.now() });
    setSection('canvas');
    showToast(`Added note "${note.title || 'Quick Note'}" to canvas`);
  };

  const handleDropScriptToBoard = (script: ScriptBlueprint) => {
    if (!activeBoard) return;
    const body =
      script.full_spoken_script ||
      script.timeline
        .map((b) => `${b.section ? `[${b.section}] ` : ''}${b.spokenScript || b.onScreenText}`)
        .filter(Boolean)
        .join('\n\n') ||
      script.subtitle ||
      script.goal;
    let placedNodeId = '';
    onUpdateBoard(activeBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, {
        kind: 'output',
        title: script.title || 'Script Blueprint',
        content: body,
        width: 350,
        height: 250,
        accentColor: '#2BB3C0',
      });
      placedNodeId = placed.importedNodeId;
      return placed.board;
    });
    if (placedNodeId) setFocusNodeRequest({ nodeId: placedNodeId, id: Date.now() });
    setSection('canvas');
    showToast(`Added script "${script.title}" to canvas`);
  };

  const handleSaveCustomPromptUnified = (prompt: SlashPromptItem) => {
    if (externalSaveCustomPrompt) {
      externalSaveCustomPrompt(prompt);
    } else {
      setCustomPrompts((prev) => [prompt, ...prev.filter((p) => p.id !== prompt.id)]);
    }
    showToast(`Saved /${prompt.command} prompt`);
  };

  const handleDeleteCustomPromptUnified = (id: string) => {
    if (externalDeleteCustomPrompt) {
      externalDeleteCustomPrompt(id);
    } else {
      setCustomPrompts((prev) => prev.filter((p) => p.id !== id));
    }
    showToast('Deleted custom prompt');
  };

  const handleAddFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    onCreateFolder(newFolderName.trim());
    setNewFolderName('');
    setAddingFolder(false);
  };

  const handleTogglePinBoard = (board: AiBoard) => {
    const nowIso = new Date().toISOString();
    let nextPinned = false;
    onUpdateBoard(board.id, (prev) => {
      const res = applyBoardPinToggle(prev, nowIso);
      nextPinned = res.nextPinned;
      return res.board;
    });
    showToast(nextPinned ? `Pinned "${board.title}"` : `Unpinned "${board.title}"`);
  };

  const handleToggleArchiveBoard = (board: AiBoard) => {
    const nowIso = new Date().toISOString();
    let nextArchived = false;
    onUpdateBoard(board.id, (prev) => {
      const res = applyBoardArchiveToggle(prev, nowIso);
      nextArchived = res.nextArchived;
      return res.board;
    });
    if (nextArchived && activeBoard?.id === board.id && section === 'canvas') {
      const fallback = activeBoards.find((b) => b.id !== board.id && !b.archived);
      if (fallback) onSelectBoard(fallback.id);
    }
    showToast(nextArchived ? `Archived "${board.title}"` : `Restored "${board.title}" from archive`);
  };

  const handleSoftDeleteBoard = (boardId: string) => {
    const target = activeBoards.find((b) => b.id === boardId);
    const nowIso = new Date().toISOString();
    onUpdateBoard(boardId, (prev) => ({ ...prev, deletedAt: nowIso, updatedAt: nowIso }));
    if (activeBoard?.id === boardId) {
      const next = activeBoards.find((b) => b.id !== boardId && !b.archived) || activeBoards.find((b) => b.id !== boardId);
      if (next) {
        onSelectBoard(next.id);
      } else {
        setSection('deleted');
      }
    }
    showToast(`Moved "${target?.title || 'board'}" to Deleted Boards (Trash)`);
  };

  const handleRestoreBoard = (boardId: string) => {
    onUpdateBoard(boardId, (prev) => {
      const { deletedAt: _removed, ...rest } = prev;
      return { ...rest, updatedAt: new Date().toISOString() };
    });
    onSelectBoard(boardId);
    setSection('canvas');
    showToast('Restored board from Trash');
  };

  const visibleDashboardBoards = useMemo(() => {
    const q = boardsSearchQuery.trim().toLowerCase();
    return activeBoards
      .filter((b) => {
        if (selectedFolderId && b.folderId !== selectedFolderId) return false;
        const isArchived = Boolean(b.archived);
        const isPinned = Boolean(b.pinned || b.starred);
        if (boardsFilter === 'archived') {
          if (!isArchived) return false;
        } else if (boardsFilter === 'pinned') {
          if (isArchived || !isPinned) return false;
        } else {
          if (isArchived) return false;
        }
        if (q && !b.title.toLowerCase().includes(q) && !b.description.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aPin = a.pinned || a.starred ? 1 : 0;
        const bPin = b.pinned || b.starred ? 1 : 0;
        if (aPin !== bPin) return bPin - aPin;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [activeBoards, selectedFolderId, boardsFilter, boardsSearchQuery]);

  const sectionLabelMap: Record<BoardWorkspaceSection, string> = {
    canvas: 'Strategy Board',
    boards: 'Boards',
    deleted: 'Deleted Boards',
    videos: 'Video Radar',
    'ig-pulse': 'Daily IG Pulse',
    prompts: 'Prompts',
    vault: 'Vault',
    studio: 'Repurpose',
    templates: 'Templates',
  };

  useEffect(() => {
    onActiveSectionChange?.(sectionLabelMap[section] || section);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  const handleExportActiveBoardMarkdown = () => {
    if (!activeBoard) return;
    const md = exportBoardToMarkdown(activeBoard, resolvedBrandName);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(activeBoard.title || 'ai-agent-board').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Exported board to Markdown (.md)');
  };

  const isLightTheme = themeMode === 'light';
  const glassPillClasses = isLightTheme
    ? 'bg-white/96 md:bg-white/88 md:backdrop-blur-xl border border-slate-900/12 text-slate-900 shadow-[0_12px_32px_rgba(15,23,42,0.12)]'
    : 'bg-[#10141A]/95 md:bg-[#111419]/82 md:backdrop-blur-xl border border-white/[0.12] text-[#F8FAFC] shadow-[0_14px_38px_rgba(0,0,0,0.52)]';

  return (
    <div
      data-testid="mr-board-workspace-root"
      data-fullscreen={isBoardFullscreen ? 'true' : 'false'}
      data-board-theme={themeMode}
      className={
        isBoardFullscreen
          ? `ab-workspace fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} w-screen h-[100dvh] pt-[max(0.25rem,env(safe-area-inset-top))] pb-[max(0px,env(safe-area-inset-bottom))] px-safe flex overflow-hidden`
          : 'ab-workspace relative flex-1 min-h-0 flex overflow-hidden'
      }
      style={{ backgroundColor: 'var(--ab-canvas-bg)', color: 'var(--ab-text)' }}
    >
      {mobileSidebarOpen && (
        <div
          className={`md:hidden fixed inset-0 ${LAYER_CLASS.MODAL_BACKDROP} bg-black/55`}
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Mobile-Only Slide-Over Boards Drawer (< 768px untouched; removed on desktop) */}
      <aside
        data-testid="ai-board-boards-drawer"
        className={`md:hidden h-full border-r border-[var(--ab-border)] flex-col shrink-0 transition-all duration-200 ${
          mobileSidebarOpen
            ? `fixed inset-y-0 left-0 ${LAYER_CLASS.MODAL_DIALOG} w-[272px] shadow-2xl flex pb-[max(0.75rem,env(safe-area-inset-bottom))]`
            : 'hidden'
        }`}
        style={{ backgroundColor: 'var(--ab-sidebar-bg)' }}
      >
        {/* Brand Switcher */}
        <div className="px-3 py-3 border-b border-[var(--ab-border)] flex items-center justify-between gap-2">
          {activeBrand && (
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                style={{ backgroundColor: activeBrand.avatarColor }}
              >
                {activeBrand.name.slice(0, 2).toUpperCase()}
              </span>
              <select
                aria-label={tUi('board:workspace.activeBrandWorkspace')}
                value={activeBrand.id}
                onChange={(e) => onSelectBrand(e.target.value)}
                className="bg-transparent text-base md:text-xs font-semibold text-[var(--ab-text)] focus:outline-none truncate flex-1 cursor-pointer"
              >
                {brands.map((b) => (
                  <option key={b.id} value={b.id} style={{ color: '#0F172A' }}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            type="button"
            aria-label={tUi('board:workspace.closeBoardsDrawer')}
            onClick={() => setMobileSidebarOpen(false)}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Unified Smooth Scrollable Sidebar Body: Actions -> Momentum -> Swipeable Functions -> Folders -> Recent Boards */}
        <div
          data-testid="ai-board-sidebar-scroll"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-3"
        >
          {/* New Board + 5-Step Agent System CTAs */}
          <div className="p-2.5 space-y-1.5">
            <button
              type="button"
              data-testid="ai-board-new-btn"
              onClick={() => handleCreateBlankBoard(selectedFolderId || undefined)}
              className={`w-full min-h-[42px] md:min-h-0 inline-flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-semibold text-white cursor-pointer whitespace-nowrap ${
                sidebarCollapsed && !mobileSidebarOpen ? 'px-0' : 'px-3'
              }`}
              style={{ backgroundColor: 'var(--ab-accent)' }}
            >
              <Plus className="w-4 h-4 shrink-0" />
              {(!sidebarCollapsed || mobileSidebarOpen) && (
                <span>{tUi('board:agentModals.newBoard')}</span>
              )}
            </button>
            {(!sidebarCollapsed || mobileSidebarOpen) && (
              <button
                type="button"
                data-testid="mr-agent-5step-btn"
                onClick={handleLaunchFiveStepSystem}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl py-1.5 px-2.5 text-[11px] font-semibold border border-[var(--ab-border)] hover:border-cyan-400 text-cyan-300 cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: 'var(--ab-surface)' }}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{tUi('board:agentModals.n5StepAgentSystem')}</span>
              </button>
            )}
          </div>

          {/* Clickable Momentum Progress Pill */}
          {(!sidebarCollapsed || mobileSidebarOpen) && (
            <div className="px-2.5 pb-2">
              <button
                type="button"
                data-testid="sidebar-momentum-btn"
                onClick={() => setMomentumOpen(true)}
                className="w-full rounded-xl border border-[var(--ab-border)] px-2.5 py-2 text-left hover:border-sky-400/50 cursor-pointer space-y-1.5"
                style={{ backgroundColor: 'var(--ab-surface)' }}
              >
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1 text-sky-400">
                    <Flame className="w-3.5 h-3.5" /> {tUi('board:sidebar.momentum')}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--ab-muted)]">
                    {momentum.completedCount}/{momentum.totalCount}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-black/30 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all"
                    style={{ width: `${momentum.percent}%` }}
                  />
                </div>
              </button>
            </div>
          )}

          {/* Swipe-Shrinkable & Collapsible Workspace Functions Section */}
          {(() => {
            const navItems = [
              { id: 'canvas', label: tUi('board:sidebar.strategyBoard'), icon: Sparkles },
              {
                id: 'boards',
                label: `${tUi('board:workspace.boards')} (${activeBoards.filter((b) => !b.archived).length})`,
                icon: LayoutGrid,
              },
              { id: 'prompts', label: tUi('board:sidebar.prompts'), icon: Terminal },
              {
                id: 'vault',
                label: `${tUi('board:canvas.vault')} (${vaultItems.length})`,
                icon: Archive,
              },
              { id: 'templates', label: tUi('board:sidebar.templates'), icon: LayoutTemplate },
              { id: 'studio', label: tUi('board:contentStudio.repurpose'), icon: Wand2 },
              { id: 'videos', label: tUi('board:sidebar.videoRadar'), icon: Radar },
              { id: 'ig-pulse', label: tUi('board:sidebar.igPulse'), icon: Instagram },
              {
                id: 'deleted',
                label: `${tUi('board:sidebar.deletedBoards')} (${trashedBoards.length})`,
                icon: Trash2,
              },
            ] as const;

            const activeItem = navItems.find((i) => i.id === section) || navItems[0];
            const ActiveIcon = activeItem.icon;
            const showExpandedSidebar = !sidebarCollapsed || mobileSidebarOpen;

            return (
              <div
                className="px-2"
                onTouchStart={(e) => {
                  if (e.touches[0]) handleFunctionsSwipeStart(e.touches[0].clientY);
                }}
                onTouchEnd={(e) => {
                  if (e.changedTouches[0]) handleFunctionsSwipeEnd(e.changedTouches[0].clientY);
                }}
              >
                {showExpandedSidebar && (
                  <button
                    type="button"
                    data-testid="sidebar-functions-toggle"
                    onClick={handleFunctionsToggleClick}
                    onPointerDown={(e) => handleFunctionsSwipeStart(e.clientY)}
                    onPointerUp={(e) => handleFunctionsSwipeEnd(e.clientY)}
                    title={
                      tUi('board:sidebar.clickOrSwipeUpDown')
                    }
                    className="w-full flex items-center justify-between gap-2 px-1.5 py-1.5 mb-1 rounded-lg text-[10px] font-mono uppercase tracking-wider text-[var(--ab-muted)] hover:text-[var(--ab-text)] hover:bg-[var(--ab-surface-elevated)] transition-colors cursor-ns-resize select-none"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <GripHorizontal className="w-3.5 h-3.5 text-[var(--ab-muted)]" />
                      <span>{tUi('board:sidebar.functions')}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[9px] opacity-80">
                      <span>{functionsExpanded ? (tUi('board:sidebar.shrink')) : (tUi('board:sidebar.expand'))}</span>
                      {functionsExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>
                )}

                {showExpandedSidebar && !functionsExpanded ? (
                  <button
                    type="button"
                    data-testid="sidebar-functions-compact-pill"
                    onClick={handleFunctionsToggleClick}
                    onPointerDown={(e) => handleFunctionsSwipeStart(e.clientY)}
                    onPointerUp={(e) => handleFunctionsSwipeEnd(e.clientY)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--ab-accent-soft)] text-[var(--ab-accent)] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <ActiveIcon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{activeItem.label}</span>
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
                  </button>
                ) : (
                  <nav className="space-y-0.5" aria-label={tUi('board:workspace.youtumaxAgentNavigation')}>
                    {navItems.map((item) => {
                      const Icon = item.icon;
                      const active = section === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-testid={`ai-board-nav-${item.id}`}
                          title={item.label}
                          onClick={() => {
                            setSection(item.id);
                            setMobileSidebarOpen(false);
                          }}
                          className={`w-full min-h-[38px] md:min-h-0 flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[var(--ab-accent-soft)] text-[var(--ab-accent)] font-semibold'
                              : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)] hover:bg-[var(--ab-surface-elevated)]'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          {showExpandedSidebar && <span className="truncate">{item.label}</span>}
                        </button>
                      );
                    })}
                  </nav>
                )}
              </div>
            );
          })()}

          {/* Folders + Recent Boards (always reachable via scroll & immediately visible when Functions are shrunk) */}
          {(!sidebarCollapsed || mobileSidebarOpen) && (
            <div className="px-3 pt-4 pb-2 space-y-4 border-t border-[var(--ab-border)] mt-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[var(--ab-muted)]">
                  <span>
                    {tUi('board:sidebar.folders')} ({folders.length})
                  </span>
                  <button
                    type="button"
                    aria-label={tUi('board:sidebar.newFolder')}
                    onClick={() => setAddingFolder((v) => !v)}
                    className="hover:text-[var(--ab-text)] cursor-pointer p-1"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                </div>
                {addingFolder && (
                  <form onSubmit={handleAddFolderSubmit} className="flex items-center gap-1">
                    <input
                      autoFocus
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      placeholder={tUi('board:sidebar.folderName')}
                      className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-base md:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--ab-accent)' }}
                    >
                      {tUi('board:brands.add')}
                    </button>
                  </form>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFolderId(null);
                    setSection('boards');
                    setMobileSidebarOpen(false);
                  }}
                  className={`w-full min-h-[34px] md:min-h-0 flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer ${
                    selectedFolderId === null
                      ? 'text-[var(--ab-text)] font-medium'
                      : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                  }`}
                >
                  <Folder className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tUi('board:agentModals.allBoards')}</span>
                </button>
                {folders.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setSelectedFolderId(f.id);
                      setSection('boards');
                      setMobileSidebarOpen(false);
                    }}
                    className={`w-full min-h-[34px] md:min-h-0 flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer ${
                      selectedFolderId === f.id
                        ? 'bg-[var(--ab-accent-soft)] text-[var(--ab-accent)] font-medium'
                        : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                    }`}
                  >
                    <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: f.color }} />
                    <span className="truncate">{f.name}</span>
                  </button>
                ))}
              </div>

              <div className="space-y-1">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ab-muted)]">
                  {tUi('board:sidebar.recentBoards')}
                </div>
                {sortStrategyBoardsForSidebar(activeBoards)
                  .slice(0, 8)
                  .map((b) => {
                    const isPinned = Boolean(b.pinned || b.starred);
                    const isCurrent = activeBoard?.id === b.id && section === 'canvas';
                    return (
                      <div
                        key={b.id}
                        className={`group/rb flex items-center gap-1 rounded-lg px-1.5 py-1 transition-colors ${
                          isCurrent
                            ? 'bg-[var(--ab-surface-elevated)] text-[var(--ab-text)] font-medium'
                            : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)] hover:bg-white/[0.03]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectBoard(b.id);
                            setSection('canvas');
                            setMobileSidebarOpen(false);
                          }}
                          className="flex-1 min-w-0 min-h-[44px] md:min-h-[28px] text-left text-xs truncate cursor-pointer flex items-center gap-1.5"
                        >
                          {isPinned && (
                            <Pin className="w-3 h-3 shrink-0 text-[#38bdf8] fill-[#38bdf8]" />
                          )}
                          <span className="truncate">{b.title}</span>
                        </button>
                        {/* Touch-safe always-visible mobile actions trigger (no hover trap) */}
                        <button
                          type="button"
                          data-testid={`mobile-recent-board-actions-${b.id}`}
                          aria-label={tUi('board:auto.moreActionsFor', { v1: b.title })}
                          onClick={(e) => {
                            e.stopPropagation();
                            setMobileSidebarOpen(false);
                            setMobileBoardItemActionTarget(b);
                          }}
                          className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--ab-muted)] hover:text-[var(--ab-text)] hover:bg-white/[0.08] cursor-pointer shrink-0"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                        {/* Desktop hover actions preserved untouched on md+ */}
                        <div className="hidden md:group-hover/rb:flex md:group-focus-within/rb:flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            title={isPinned ? tUi('board:auto.unpinBoard') : tUi('board:auto.pinBoard')}
                            aria-label={isPinned ? tUi('board:auto.unpin', { v1: b.title }) : tUi('board:auto.pin', { v1: b.title })}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTogglePinBoard(b);
                            }}
                            className={`p-1 rounded hover:bg-white/[0.08] cursor-pointer ${
                              isPinned ? 'text-[#38bdf8]' : 'text-[var(--ab-muted)] hover:text-[#38bdf8]'
                            }`}
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            title={tUi('board:workspace.archiveBoard')}
                            aria-label={tUi('board:auto.archive', { v1: b.title })}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleArchiveBoard(b);
                            }}
                            className="p-1 rounded text-[var(--ab-muted)] hover:text-[var(--ab-text)] hover:bg-white/[0.08] cursor-pointer"
                          >
                            <Archive className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            title={tUi('board:workspace.moveBoardToTrash')}
                            aria-label={tUi('board:auto.delete', { v1: b.title })}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSoftDeleteBoard(b.id);
                            }}
                            className="p-1 rounded text-[var(--ab-muted)] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Actions: Theme Toggle (Mobile Drawer Only — Workspace API & MCP removed) */}
        <div className="p-2.5 border-t border-[var(--ab-border)] space-y-1.5 shrink-0">
          <button
            type="button"
            data-testid="ai-board-theme-toggle"
            onClick={() => onChangeThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
            className="w-full min-h-[42px] md:min-h-0 flex items-center justify-center gap-2 px-2.5 py-2 rounded-xl border border-[var(--ab-border)] text-xs font-medium text-[var(--ab-text)] hover:border-[var(--ab-accent)] cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            {themeMode === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                {(!sidebarCollapsed || mobileSidebarOpen) && <span>{tUi('board:workspace.lightWhiteboard')}</span>}
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                {(!sidebarCollapsed || mobileSidebarOpen) && <span>{tUi('board:workspace.darkStudio')}</span>}
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Container */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {/* Mobile-Only Sub-Header (< 768px — >=44px touch targets, zero wrap/overflow, Board Actions sheet) */}
        <header
          data-testid="strategy-board-mobile-subheader"
          className="md:hidden min-h-[56px] px-2.5 py-1.5 border-b border-[var(--ab-border)] flex items-center justify-between gap-1.5 shrink-0"
          style={{ backgroundColor: 'var(--ab-surface)' }}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              data-testid="ai-board-mobile-menu-btn"
              aria-label={tUi('board:workspace.toggleBoardsDrawer')}
              aria-expanded={mobileSidebarOpen}
              onClick={() => setMobileSidebarOpen((open) => !open)}
              className="min-h-[44px] min-w-[44px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--ab-border)] text-xs font-medium text-[var(--ab-text)] hover:border-[var(--ab-accent)] cursor-pointer whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--ab-surface-elevated)' }}
            >
              <Menu className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{tUi('board:workspace.boards')}</span>
            </button>
            {section === 'canvas' && activeBoard ? (
              <input
                aria-label={tUi('board:workspace.boardTitle')}
                value={activeBoard.title}
                onChange={(e) =>
                  onUpdateBoard(activeBoard.id, (prev) => ({
                    ...prev,
                    title: e.target.value,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                className="bg-transparent font-semibold text-base sm:text-sm text-[var(--ab-text)] focus:outline-none truncate flex-1 min-w-0 px-1"
              />
            ) : (
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setSection('canvas')}
                  className="min-h-[44px] px-2.5 rounded-xl border border-[#38bdf8]/40 bg-[#38bdf8]/12 text-[#38bdf8] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{tUi('board:workspace.canvas')}</span>
                </button>
                <span className="font-semibold text-sm truncate text-[var(--ab-text)]">
                  {sectionLabelMap[section] || section}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {section === 'canvas' && activeBoard && (
              <button
                type="button"
                data-testid="strategy-board-header-pin-btn"
                title={activeBoard.pinned || activeBoard.starred ? tUi('board:auto.unpinBoard') : tUi('board:auto.pinBoard')}
                aria-label={
                  activeBoard.pinned || activeBoard.starred
                    ? tUi('board:auto.unpin', { v1: activeBoard.title })
                    : tUi('board:auto.pin', { v1: activeBoard.title })
                }
                aria-pressed={Boolean(activeBoard.pinned || activeBoard.starred)}
                onClick={() => handleTogglePinBoard(activeBoard)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                  activeBoard.pinned || activeBoard.starred
                    ? 'border-[#38bdf8]/50 text-[#38bdf8] bg-[#38bdf8]/12'
                    : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[#38bdf8]'
                }`}
              >
                <Pin
                  className={`w-4 h-4 ${activeBoard.pinned || activeBoard.starred ? 'fill-[#38bdf8]' : ''}`}
                />
              </button>
            )}

            <button
              type="button"
              data-testid="mr-header-studio-btn"
              aria-label={tUi('board:workspace.repurposeContent')}
              title={tUi('board:workspace.repurposeContent')}
              onClick={() => setSection(section === 'studio' ? 'canvas' : 'studio')}
              className="min-h-[44px] min-w-[44px] sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-[#0B0E11] cursor-pointer whitespace-nowrap"
              style={{ backgroundColor: 'var(--ab-accent)' }}
            >
              <Wand2 className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{tUi('board:workspace.repurpose')}</span>
            </button>

            <button
              type="button"
              data-testid="mobile-board-actions-btn"
              aria-label={tUi('board:workspace.boardActions')}
              aria-expanded={mobileBoardActionsOpen}
              title={tUi('board:workspace.boardActions')}
              onClick={() => setMobileBoardActionsOpen(true)}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-[var(--ab-border)] text-[var(--ab-text)] hover:border-[var(--ab-accent)] cursor-pointer transition-colors"
              style={{ backgroundColor: 'var(--ab-surface-elevated)' }}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Workspace Sections */}
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          {toastMsg && (
            <div
              role="status"
              className={`pointer-events-none fixed bottom-20 right-5 ${LAYER_CLASS.TOAST_TOOLTIP} px-3.5 py-1.5 rounded-full border border-[var(--ab-accent)] shadow-lg text-xs font-medium whitespace-nowrap`}
              style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-accent)' }}
            >
              {toastMsg}
            </div>
          )}
          <div
            data-tour="strategy-board-stage"
            className="relative flex-1 min-w-0 min-h-0 flex overflow-hidden"
          >
          {/* Desktop Top-Left Board Identity & Utility Pill (Safe-Zone: clears Left Dock, Brand Pill, Top-Center & Top-Right on one clean row) */}
          <div
            data-testid="aiboard-desktop-floating-bar"
            onPointerDown={(e) => e.stopPropagation()}
            className={`hidden md:flex flex-nowrap items-center gap-1 p-1 rounded-2xl absolute z-30 shrink-0 whitespace-nowrap ${
              isBoardFullscreen
                ? 'top-3 left-5 max-w-[275px]'
                : 'md:top-[62px] md:left-[76px] lg:left-[180px] md:max-w-[248px] xl:top-3 xl:left-[180px] xl:max-w-[275px]'
            } ${glassPillClasses}`}
          >
            {section !== 'canvas' && (
              <button
                type="button"
                data-testid="aiboard-back-to-canvas-btn"
                onClick={() => setSection('canvas')}
                className={`h-8 px-2.5 rounded-xl inline-flex items-center gap-1 text-xs font-semibold cursor-pointer transition-colors shrink-0 ${
                  isLightTheme
                    ? 'bg-[#38bdf8] text-white hover:bg-[#38bdf8]'
                    : 'bg-[#38bdf8]/18 border border-[#38bdf8]/45 text-[#38bdf8] hover:bg-[#38bdf8]/28'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{tUi('board:workspace.canvas')}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="aiboard-top-board-title"
              title={activeBoard?.title ? tUi('board:auto.clickToSwitchBoardsK', { v1: activeBoard.title }) : tUi('board:auto.switchBoardK')}
              onClick={() => setQuickSwitcherOpen(true)}
              className={`h-8 px-2.5 rounded-xl inline-flex items-center gap-1.5 min-w-0 max-w-[150px] text-xs font-semibold cursor-pointer transition-colors ${
                isLightTheme
                  ? 'text-slate-900 hover:bg-slate-900/[0.05]'
                  : 'text-[#F8FAFC] hover:bg-white/[0.07]'
              }`}
            >
              <span className="truncate">{activeBoard?.title || tUi('board:sidebar.strategyBoard')}</span>
            </button>

            <div
              className={`h-4 w-px mx-0.5 shrink-0 ${isLightTheme ? 'bg-slate-900/12' : 'bg-white/[0.12]'}`}
              aria-hidden="true"
            />

            {section === 'canvas' && (
              <button
                type="button"
                data-testid="aiboard-top-search-btn"
                title={tUi('board:workspace.searchCardsOnThisBoard')}
                aria-label={tUi('board:workspace.searchBoardCards')}
                onClick={() => setCanvasSearchToggleReq((n) => n + 1)}
                className={`group w-8 h-8 rounded-xl inline-flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                  isLightTheme
                    ? 'text-slate-600 hover:text-slate-950 hover:bg-slate-900/[0.05]'
                    : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Search className="w-3.5 h-3.5 transition-transform duration-150 group-hover:scale-105" />
              </button>
            )}

            <button
              type="button"
              data-testid="canvas-theme-split-toggle"
              title={isLightTheme ? tUi('board:auto.switchToDarkBoard') : tUi('board:auto.switchToLightWhiteboard')}
              aria-label={isLightTheme ? tUi('board:auto.switchToDarkBoard') : tUi('board:auto.switchToLightWhiteboard')}
              onClick={() => onChangeThemeMode(isLightTheme ? 'dark' : 'light')}
              className={`group w-8 h-8 rounded-xl inline-flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                isLightTheme
                  ? 'hover:bg-slate-900/[0.05]'
                  : 'hover:bg-white/[0.08]'
              }`}
            >
              <svg
                viewBox="0 0 20 20"
                className="w-4 h-4 transition-transform duration-200 group-hover:scale-105"
                aria-hidden="true"
              >
                <circle
                  cx="10"
                  cy="10"
                  r="8"
                  fill={isLightTheme ? '#0F172A' : '#F8FAFC'}
                  stroke={isLightTheme ? '#0F172A' : 'rgba(255,255,255,0.65)'}
                  strokeWidth="1.4"
                />
                <path
                  d="M10 2 A8 8 0 0 1 10 18 Z"
                  fill={isLightTheme ? '#FFFFFF' : '#0B0E11'}
                />
              </svg>
            </button>

            <div ref={floatingOverflowRef} className="relative shrink-0">
              <button
                type="button"
                data-testid="aiboard-floating-more-btn"
                title={tUi('board:workspace.boardActionsSettings')}
                aria-label={tUi('board:workspace.moreBoardOptions')}
                aria-expanded={floatingOverflowOpen}
                aria-haspopup="menu"
                onClick={() => setFloatingOverflowOpen((o) => !o)}
                className={`group w-8 h-8 rounded-xl inline-flex items-center justify-center cursor-pointer transition-colors ${
                  floatingOverflowOpen
                    ? isLightTheme
                      ? 'bg-slate-900/10 text-slate-950'
                      : 'bg-white/[0.12] text-white'
                    : isLightTheme
                      ? 'text-slate-600 hover:text-slate-950 hover:bg-slate-900/[0.05]'
                      : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <MoreHorizontal className="w-4 h-4 transition-transform duration-150 group-hover:scale-105" />
              </button>

              {floatingOverflowOpen && (
                <div
                  role="menu"
                  data-testid="aiboard-floating-more-menu"
                  className={`absolute left-0 top-[calc(100%+10px)] w-64 rounded-2xl p-2 space-y-1 z-50 ${glassPillClasses}`}
                >
                  {activeBoard && (
                    <div
                      className={`px-2 py-1.5 mb-1 rounded-xl border ${
                        isLightTheme
                          ? 'bg-slate-50 border-slate-900/10'
                          : 'bg-white/[0.04] border-white/[0.08]'
                      }`}
                    >
                      <div className="text-[10px] font-mono uppercase tracking-wider opacity-60 mb-0.5">{tUi('board:workspace.activeBoard')}{' '}</div>
                      <input
                        aria-label={tUi('board:workspace.boardTitle')}
                        value={activeBoard.title}
                        onChange={(e) =>
                          onUpdateBoard(activeBoard.id, (prev) => ({
                            ...prev,
                            title: e.target.value,
                            updatedAt: new Date().toISOString(),
                          }))
                        }
                        className="w-full bg-transparent text-xs font-semibold focus:outline-none truncate"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    data-testid="aiboard-floating-new-btn"
                    onClick={() => {
                      handleCreateBlankBoard(selectedFolderId || undefined);
                      setFloatingOverflowOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>{tUi('board:workspace.newBoard')}</span>
                  </button>

                  {activeBoard && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        handleTogglePinBoard(activeBoard);
                        setFloatingOverflowOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                        isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5 text-[#38bdf8]" />
                      <span>{activeBoard.pinned || activeBoard.starred ? tUi('board:auto.unpinBoard2') : tUi('board:auto.pinBoard2')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShareModalOpen(true);
                      setFloatingOverflowOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                    }`}
                  >
                    <Share2 className="w-3.5 h-3.5 text-sky-400" />
                    <span>{tUi('board:workspace.shareBoard')}</span>
                  </button>

                  {section === 'canvas' && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setHistoryDrawerOpen(false);
                          setRightDockPanel(null);
                          setNotesDrawerOpen((o) => !o);
                          setFloatingOverflowOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                          isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 text-sky-400" />
                        <span>{tUi('board:workspace.boardNotes')}</span>
                        <span className="ml-auto font-mono text-[10px] opacity-55">N</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setNotesDrawerOpen(false);
                          setRightDockPanel(null);
                          setHistoryDrawerOpen((o) => !o);
                          setFloatingOverflowOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                          isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                        }`}
                      >
                        <History className="w-3.5 h-3.5 text-indigo-400" />
                        <span>{tUi('board:workspace.versionHistory')}</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleSaveBoardAsTemplate();
                      setFloatingOverflowOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{tUi('board:workspace.saveTemplate')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleExportActiveBoardMarkdown();
                      setFloatingOverflowOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{tUi('board:workspace.exportMd')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleLaunchFiveStepSystem();
                      setFloatingOverflowOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" />
                    <span>{tUi('board:workspace.n5StepContentSystem')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setQuickSwitcherOpen(true);
                      setFloatingOverflowOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5 opacity-70" />
                    <span>{tUi('board:workspace.quickSwitcher')}</span>
                    <span className="ml-auto font-mono text-[10px] opacity-55">⌘K</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsBoardFullscreen((v) => !v);
                      setFloatingOverflowOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                    }`}
                  >
                    {isBoardFullscreen ? (
                      <Minimize2 className="w-3.5 h-3.5 opacity-70" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5 opacity-70" />
                    )}
                    <span>{isBoardFullscreen ? tUi('board:auto.exitFullscreen') : tUi('board:auto.fullscreenCanvas')}</span>
                    <span className="ml-auto font-mono text-[10px] opacity-55">F</span>
                  </button>

                  {activeBoard && (
                    <>
                      <div
                        className={`my-1 h-px ${isLightTheme ? 'bg-slate-900/10' : 'bg-white/[0.08]'}`}
                      />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handleSoftDeleteBoard(activeBoard.id);
                          setFloatingOverflowOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{tUi('board:workspace.moveBoardToTrash2')}</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {section === 'canvas' && activeBoard && activeBrand && (
            <AiBoardCanvas
              board={activeBoard}
              brands={brands}
              activeBrand={activeBrand}
              themeMode={themeMode}
              onChangeThemeMode={onChangeThemeMode}
              isBoardFullscreen={isBoardFullscreen}
              customPrompts={customPrompts}
              pinnedPromptIds={pinnedPromptIds}
              ultraEcoMode={ultraEcoMode}
              pendingPrompt={pendingPrompt}
              onConsumePendingPrompt={() => setPendingPrompt(null)}
              onChangeBoard={(updater, options) => onUpdateBoard(activeBoard.id, updater, options)}
              onSaveToVault={handleQuickSaveToVault}
              onSaveAsTemplate={handleSaveBoardAsTemplate}
              onNotify={showToast}
              onSendToScriptStudio={onSendToScriptStudio}
              onSendToCarouselStudio={onSendToCarouselStudio}
              onOpenRepurposeWithText={(title, content) => {
                if (onOpenContentStudio) {
                  onOpenContentStudio({ title, content });
                } else {
                  setRepurposeSeed({ title, content });
                  setSection('studio');
                }
              }}
              onDropVideoOnBoard={handleDropVideoOnBoard}
              onSelectCopilotContext={onSelectCopilotContext}
              onSelectedNodeIdsChange={onSelectedBoardNodeIdsChange}
              activeRightPanel={rightDockPanel}
              onToggleRightPanel={(panel) => {
                setNotesDrawerOpen(false);
                setHistoryDrawerOpen(false);
                setHasUsedDiscovery(true);
                setRightDockPanel((cur) => (cur === panel ? null : panel));
              }}
              onOpenShortcuts={() => setShortcutsOpen(true)}
              focusNodeRequest={focusNodeRequest}
              onConsumeFocusNode={() => setFocusNodeRequest(null)}
              copilotOpen={copilotOpen}
              onToggleCopilot={onToggleCopilot}
              customSkills={customSkills}
              activeSkillId={activeSkillId}
              onSelectSkill={onSelectSkill}
              onOpenSkillTrainer={onOpenSkillTrainer}
              onOpenTeleprompter={handleOpenTeleprompter}
              onAskCopilotAboutBlueprint={onAskCopilotAboutBlueprint}
              workspaceMentionCatalog={buildWorkspaceMentionCatalog({
                board: activeBoard,
                scripts,
                brainstormSessions,
                carouselDecks,
                ideaNotes,
                vaultItems,
              })}
              cameraGear={cameraGear}
              activeProfileId={activeProfileId}
              activeProfileName={activeProfileName}
              activePersonalization={activePersonalization}
              creatorMemory={creatorMemory}
              onApplyBrainPreferencesUpdate={onApplyBrainPreferencesUpdate}
              onStartFilmingFromReadyPost={onStartFilmingFromReadyPost}
              externalMobileTabRequest={externalMobileTabRequest}
              onConsumeExternalMobileTabRequest={onConsumeExternalMobileTabRequest}
              embeddedAgentChat={
                !isMdViewport && renderEmbeddedAgentChat ? renderEmbeddedAgentChat() : undefined
              }
              usingEmbeddedAgentPane={Boolean(isMdViewport && desktopAgentOpen && renderEmbeddedAgentChat)}
              onFocusEmbeddedAgent={() => {
                setDesktopAgentOpen(true);
                if (typeof window !== 'undefined') {
                  window.requestAnimationFrame(() => {
                    const el = document.querySelector<HTMLTextAreaElement>(
                      '[data-testid="studio-embedded-ai-agent-pane"] textarea'
                    );
                    el?.focus();
                  });
                }
              }}
              onRetryInspirationAnalysis={onRetryInspirationAnalysis}
              externalSearchToggleRequest={canvasSearchToggleReq}
              onOpenMobileLibrary={() => setMobileLibrarySheetOpen(true)}
              bottomLeftSlot={
                <AiBoardFoldersWheel
                  embeddedInBottomBar
                  folders={folders}
                  boards={activeBoards}
                  activeBoardId={activeBoard?.id}
                  selectedFolderId={selectedFolderId}
                  themeMode={themeMode}
                  isBoardFullscreen={isBoardFullscreen}
                  onSelectFolder={setSelectedFolderId}
                  onSelectBoard={(boardId) => {
                    onSelectBoard(boardId);
                    setSection('canvas');
                  }}
                  onCreateBoard={(folderId) => handleCreateBlankBoard(folderId)}
                  onCreateFolder={onCreateFolder}
                  onRenameFolder={onRenameFolder}
                  onDeleteFolder={onDeleteFolder}
                />
              }
              bottomRightSlot={
                <AiBoardLibraryDock
                  embeddedInBottomBar
                  themeMode={themeMode}
                  compact={desktopAgentOpen}
                  boards={boards}
                  activeBoardId={activeBoard?.id}
                  folders={folders}
                  selectedFolderId={selectedFolderId}
                  customPrompts={customPrompts}
                  vaultItems={vaultItems}
                  ideaNotes={ideaNotes}
                  scripts={scripts}
                  customTemplates={customTemplates}
                  onSelectBoard={(boardId) => {
                    onSelectBoard(boardId);
                    setSection('canvas');
                  }}
                  onCreateBoard={(folderId) => handleCreateBlankBoard(folderId)}
                  onLaunchFiveStepSystem={handleLaunchFiveStepSystem}
                  onRenameBoard={(boardId, nextTitle) => {
                    onUpdateBoard(boardId, (prev) => ({
                      ...prev,
                      title: nextTitle,
                      updatedAt: new Date().toISOString(),
                    }));
                  }}
                  onMoveBoardToFolder={(boardId, folderId) => {
                    onUpdateBoard(boardId, (prev) => ({
                      ...prev,
                      folderId,
                      updatedAt: new Date().toISOString(),
                    }));
                  }}
                  onTogglePinBoard={handleTogglePinBoard}
                  onToggleArchiveBoard={handleToggleArchiveBoard}
                  onSoftDeleteBoard={handleSoftDeleteBoard}
                  onRestoreBoard={handleRestoreBoard}
                  onDeleteBoardPermanently={onDeleteBoard}
                  onAddPromptAsNode={handleAddPromptAsCanvasNode}
                  onRunPromptInAgent={handleRunPromptInChat}
                  onSaveCustomPrompt={handleSaveCustomPromptUnified}
                  onDeleteCustomPrompt={handleDeleteCustomPromptUnified}
                  onDropVaultItemToCanvas={handleDropVaultItemOnBoard}
                  onDropQuickNoteToCanvas={handleDropQuickNoteToBoard}
                  onDropScriptToCanvas={handleDropScriptToBoard}
                  onLaunchTemplate={handleLaunchTemplate}
                  onSaveCurrentBoardAsTemplate={handleSaveBoardAsTemplate}
                  onDeleteCustomTemplate={deleteCustomTemplate}
                />
              }
            />
          )}

          {section === 'canvas' && !activeBoard && (
            <div className="flex-1 flex flex-col items-center justify-center p-6">
              <div className="max-w-md w-full rounded-2xl border border-white/[0.08] bg-[#10141A]/95 md:bg-[#0D1016]/88 md:backdrop-blur-xl p-8 text-center space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.55)]">
                <div className="w-11 h-11 rounded-2xl bg-[#38bdf8]/15 border border-[#38bdf8]/30 text-[#38bdf8] flex items-center justify-center mx-auto">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold text-[#F1F5F6]">{tUi('board:workspace.startYourFirstStrategyBoard')}{' '}</h2>
                  <p className="text-xs text-[#94A3B8] leading-relaxed">{tUi('board:workspace.collectSavedVideosNotesLinksAnd')}{' '}</p>
                </div>
                <button
                  type="button"
                  data-testid="empty-ai-board-create-btn"
                  onClick={() => handleCreateBlankBoard(selectedFolderId || undefined)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />{tUi('board:workspace.newStrategyBoard')}{' '}</button>
              </div>
            </div>
          )}

          {section === 'videos' && activeBrand && (
            <AiBoardVideoDatabaseView
              activeBrand={activeBrand}
              vaultItems={vaultItems}
              scoutedVideos={scoutedVideos}
              onAddScoutedVideos={(vids) => {
                setScoutedVideos((prev) => {
                  const seen = new Set(vids.map((v) => v.title.toLowerCase()));
                  return [...vids, ...prev.filter((p) => !seen.has(p.title.toLowerCase()))].slice(0, 60);
                });
                showToast(`Loaded ${vids.length} live playable reference videos`);
              }}
              onSaveVideoToVault={(item) => {
                onAddVaultItem(item);
                showToast(`Saved "${item.title}" to Reference Database`);
              }}
              onDeleteSavedVideo={(vaultId) => {
                onDeleteVaultItem(vaultId);
                showToast('Removed video from saved database');
              }}
              onDropVideoOnBoard={handleDropVideoOnBoard}
              onTurnVideoIntoScript={handleTurnVideoIntoScript}
              onSelectCopilotContext={onSelectCopilotContext}
              onDissectReelIntoScript={onDissectReelIntoScript}
              onSendReelToVideoAnalyzer={onSendReelToVideoAnalyzer}
              onSendReelToBoardAgent={onSendReelToBoardAgent}
            />
          )}

          {section === 'ig-pulse' && igPulseState && onChangeIgPulseUrl && onToggleIgPulseAutoSync && onSyncIgPulseNow && onScheduleIgPulseReminder && onScheduleAllIgPulseReminders && onDropIgPulseSuggestion && onDropAllIgPulseSuggestions && (
            <div
              data-testid="ai-board-ig-pulse-view"
              className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 pb-20 lg:pb-8"
              style={{ backgroundColor: 'var(--ab-canvas-bg)' }}
            >
              <div className="max-w-6xl mx-auto">
                <DailyInstagramPulsePanel
                  pulseState={igPulseState}
                  isSyncing={isSyncingIgPulse}
                  error={igPulseError}
                  onChangeInstagramUrl={onChangeIgPulseUrl}
                  onToggleAutoSyncDaily={onToggleIgPulseAutoSync}
                  onChangeTimelineWindow={onChangeIgPulseTimelineWindow}
                  onSyncNow={onSyncIgPulseNow}
                  onScheduleReminder={(rem) => {
                    onScheduleIgPulseReminder(rem);
                    showToast(`Scheduled reminder: ${rem.title}`);
                  }}
                  onScheduleAllReminders={(rems) => {
                    onScheduleAllIgPulseReminders(rems);
                    showToast(`Scheduled ${rems.length} IG Pulse reminders`);
                  }}
                  onDropSuggestionToBoard={(sug) => {
                    onDropIgPulseSuggestion(sug);
                    setSection('canvas');
                    showToast(`Wired "${sug.title}" onto board`);
                  }}
                  onDropAllSuggestionsToBoard={(sugs) => {
                    onDropAllIgPulseSuggestions(sugs);
                    setSection('canvas');
                    showToast(`Dropped ${sugs.length} IG Pulse ideas onto board`);
                  }}
                  onOpenBoardTab={() => setSection('canvas')}
                  onUpdatePostVerifiedViews={onUpdateIgPostVerifiedViews}
                  onApplyBulkVerifiedViews={onApplyBulkVerifiedViews}
                  vaultScripts={scripts}
                  savedAnalyses={savedAnalyses}
                  onTriggerOutlierNextMove={onTriggerPulseOutlierAction}
                  onDissectOutlierInsight={onDissectOutlierInsight}
                />
              </div>
            </div>
          )}

          {section === 'prompts' && activeBrand && (
            <AiBoardPromptsView
              activeBrand={activeBrand}
              customPrompts={customPrompts}
              pinnedPromptIds={pinnedPromptIds}
              ultraEcoMode={ultraEcoMode}
              onSaveCustomPrompt={(prompt) => {
                if (externalSaveCustomPrompt) {
                  externalSaveCustomPrompt(prompt);
                } else {
                  setCustomPrompts((prev) => [prompt, ...prev.filter((p) => p.id !== prompt.id)]);
                }
                showToast(`Saved /${prompt.command} to Prompt Library`);
              }}
              onDeleteCustomPrompt={(id) => {
                if (externalDeleteCustomPrompt) {
                  externalDeleteCustomPrompt(id);
                } else {
                  setCustomPrompts((prev) => prev.filter((p) => p.id !== id));
                }
                showToast('Deleted custom prompt');
              }}
              onTogglePinPrompt={(id) => {
                setPinnedPromptIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev]
                );
              }}
              onRunPromptInChat={handleRunPromptInChat}
            />
          )}

          {section === 'boards' && (
            <div
              data-testid="ai-board-boards-view"
              className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 md:pt-16 pb-20 lg:pb-8"
              style={{ backgroundColor: 'var(--ab-canvas-bg)' }}
            >
              <div className="max-w-6xl mx-auto space-y-5">
                {/* Learn How to Use MR Agent Onboarding Row */}
                <div
                  className="rounded-2xl border border-[var(--ab-border)] p-4 space-y-3"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-violet-400" />
                      <h2 className="text-xs font-bold uppercase tracking-wider text-sky-400">{tUi('board:workspace.learnHowToUseYoutumaxAgent')}{AGENT_TUTORIAL_COURSES.length}{' '}{tUi('board:workspace.interactiveWorkflows')}{' '}</h2>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setGuidedTourOpen(true)}
                        className="text-xs font-semibold text-cyan-400 hover:underline cursor-pointer"
                      >{tUi('board:workspace.startGuidedTour')}{' '}</button>
                      <button
                        type="button"
                        onClick={() => setShowLearnRow((v) => !v)}
                        className="text-xs text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                      >
                        {showLearnRow ? tUi('board:auto.hide') : tUi('board:auto.show')}
                      </button>
                    </div>
                  </div>
                  {showLearnRow && (
                    <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
                      {AGENT_TUTORIAL_COURSES.map((course) => (
                        <div
                          key={course.id}
                          className="rounded-xl border border-[var(--ab-border)] p-3 flex flex-col justify-between gap-2"
                          style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] font-mono text-[var(--ab-muted)]">
                              <span>{course.level}</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-2.5 h-2.5" /> {course.duration}
                              </span>
                            </div>
                            <h3 className="text-xs font-bold leading-snug">{course.title}</h3>
                            <p className="text-[11px] text-[var(--ab-muted)] line-clamp-2">{course.summary}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const match = BOARD_TEMPLATES.find((t) => t.id === course.targetTemplateId);
                              if (match) handleLaunchTemplate(match);
                              else handleLaunchFiveStepSystem();
                            }}
                            className="text-left text-[11px] font-semibold text-[var(--ab-accent)] hover:underline cursor-pointer"
                          >
                            {course.actionLabel} →
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Boards Header & Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">{tUi('board:workspace.yourStrategyBoards')}{visibleDashboardBoards.length})
                    </h1>
                    <p className="text-xs text-[var(--ab-muted)] mt-0.5">{tUi('board:workspace.spatialStrategyWorkspacesSyncedAcrossYour')}{' '}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleLaunchFiveStepSystem}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/40 bg-cyan-500/15 text-cyan-300 text-xs font-semibold cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />{' '}{tUi('board:workspace.n5StepSystem')}{' '}</button>
                    <button
                      type="button"
                      onClick={() => handleCreateBlankBoard(selectedFolderId || undefined)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--ab-accent)' }}
                    >
                      <Plus className="w-4 h-4" />{' '}{tUi('board:workspace.newBoard')}{' '}</button>
                  </div>
                </div>

                {/* Filter + Search + Grid/List Toggle */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--ab-border)]" style={{ backgroundColor: 'var(--ab-surface)' }}>
                    {(
                      [
                        { id: 'all', label: `Active (${activeBoards.filter((b) => !b.archived).length})` },
                        { id: 'pinned', label: `Pinned (${activeBoards.filter((b) => !b.archived && (b.pinned || b.starred)).length})` },
                        { id: 'archived', label: `Archived (${activeBoards.filter((b) => Boolean(b.archived)).length})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        data-testid={`boards-filter-${f.id}`}
                        onClick={() => setBoardsFilter(f.id)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                          boardsFilter === f.id ? 'text-white' : 'text-[var(--ab-muted)]'
                        }`}
                        style={boardsFilter === f.id ? { backgroundColor: 'var(--ab-accent)' } : undefined}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="w-3.5 h-3.5 text-[var(--ab-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={boardsSearchQuery}
                      onChange={(e) => setBoardsSearchQuery(e.target.value)}
                      placeholder={tUi('board:workspace.filterBoardsByTitleOrTopic')}
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs focus:outline-none focus:border-[var(--ab-accent)]"
                    />
                  </div>
                  <div className="ml-auto inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--ab-border)]" style={{ backgroundColor: 'var(--ab-surface)' }}>
                    <button
                      type="button"
                      aria-label={tUi('board:workspace.gridView')}
                      onClick={() => setBoardsLayout('grid')}
                      className={`p-1.5 rounded-lg cursor-pointer ${
                        boardsLayout === 'grid' ? 'bg-[var(--ab-accent-soft)] text-[var(--ab-accent)]' : 'text-[var(--ab-muted)]'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={tUi('board:workspace.listView')}
                      onClick={() => setBoardsLayout('list')}
                      className={`p-1.5 rounded-lg cursor-pointer ${
                        boardsLayout === 'list' ? 'bg-[var(--ab-accent-soft)] text-[var(--ab-accent)]' : 'text-[var(--ab-muted)]'
                      }`}
                    >
                      <LayoutList className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Boards Grid or List */}
                <div
                  className={
                    boardsLayout === 'grid'
                      ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
                      : 'space-y-2.5'
                  }
                >
                  {visibleDashboardBoards.map((b) => {
                    const bBrand = brands.find((br) => br.id === b.brandId) || activeBrand;
                    return (
                      <div
                        key={b.id}
                        className="rounded-2xl border border-[var(--ab-border)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--ab-accent)] transition-colors"
                        style={{ backgroundColor: 'var(--ab-surface)' }}
                      >
                        {boardsLayout === 'grid' && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectBoard(b.id);
                              setSection('canvas');
                            }}
                            className="w-full h-24 rounded-xl border border-[var(--ab-border)] overflow-hidden relative cursor-pointer"
                            style={{ backgroundColor: 'var(--ab-canvas-bg)' }}
                          >
                            <svg viewBox="0 0 320 120" className="w-full h-full">
                              {b.groups.slice(0, 6).map((g, gi) => (
                                <rect
                                  key={g.id}
                                  x={16 + (gi % 3) * 72}
                                  y={16 + Math.floor(gi / 3) * 44}
                                  width="60"
                                  height="36"
                                  rx="4"
                                  fill={`${g.accentColor}22`}
                                  stroke={g.accentColor}
                                  strokeWidth="1"
                                  strokeDasharray="3 2"
                                />
                              ))}
                              {b.nodes.slice(0, 8).map((n, ni) => (
                                <rect
                                  key={n.id}
                                  x={n.kind === 'chat' ? 236 : 22 + (ni % 3) * 68}
                                  y={n.kind === 'chat' ? 16 : 22 + Math.floor(ni / 3) * 28}
                                  width={n.kind === 'chat' ? 68 : 48}
                                  height={n.kind === 'chat' ? 88 : 18}
                                  rx="3"
                                  fill={n.kind === 'chat' ? '#6366F144' : `${n.accentColor}33`}
                                  stroke={n.accentColor}
                                  strokeWidth="1"
                                />
                              ))}
                            </svg>
                          </button>
                        )}

                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectBoard(b.id);
                                setSection('canvas');
                              }}
                              className="text-left text-sm font-semibold hover:text-[var(--ab-accent)] cursor-pointer"
                            >
                              {b.title}
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              {/* Mobile touch-safe 44x44px menu trigger replacing 22px p-1 buttons */}
                              <button
                                type="button"
                                data-testid={`mobile-board-card-actions-${b.id}`}
                                aria-label={tUi('board:auto.boardActionsFor', { v1: b.title })}
                                onClick={() => setMobileBoardItemActionTarget(b)}
                                className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </button>
                              {/* Desktop inline actions preserved on md+ */}
                              <div className="hidden md:flex items-center gap-1">
                                <button
                                  type="button"
                                  title={b.pinned || b.starred ? tUi('board:auto.unpinBoard') : tUi('board:auto.pinBoardToTop')}
                                  aria-label={b.pinned || b.starred ? tUi('board:auto.unpin', { v1: b.title }) : tUi('board:auto.pin', { v1: b.title })}
                                  onClick={() => handleTogglePinBoard(b)}
                                  className="p-1.5 rounded-lg text-[var(--ab-muted)] hover:text-[#38bdf8] hover:bg-white/[0.06] cursor-pointer"
                                >
                                  <Pin
                                    className={`w-3.5 h-3.5 ${b.pinned || b.starred ? 'fill-[#38bdf8] text-[#38bdf8]' : ''}`}
                                  />
                                </button>
                                <button
                                  type="button"
                                  title={b.archived ? tUi('board:auto.unarchiveBoard') : tUi('board:workspace.archiveBoard')}
                                  aria-label={b.archived ? tUi('board:auto.unarchive', { v1: b.title }) : tUi('board:auto.archive', { v1: b.title })}
                                  onClick={() => handleToggleArchiveBoard(b)}
                                  className={`p-1.5 rounded-lg hover:bg-white/[0.06] cursor-pointer ${
                                    b.archived
                                      ? 'text-[#38bdf8] hover:text-[#7dd3fc]'
                                      : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                                  }`}
                                >
                                  {b.archived ? (
                                    <ArchiveRestore className="w-3.5 h-3.5" />
                                  ) : (
                                    <Archive className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  title={tUi('board:workspace.saveBoardAsReusableTemplate')}
                                  aria-label={tUi('board:auto.saveAsTemplate', { v1: b.title })}
                                  onClick={() => {
                                    const tpl = createCustomTemplateFromBoard(b);
                                    saveCustomTemplate(tpl);
                                    showToast(`Saved "${b.title}" to Custom Templates`);
                                  }}
                                  className="p-1.5 rounded-lg text-[var(--ab-muted)] hover:text-emerald-400 hover:bg-white/[0.06] cursor-pointer"
                                >
                                  <Star className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title={tUi('board:workspace.moveBoardToTrash')}
                                  aria-label={tUi('board:auto.moveToTrash', { v1: b.title })}
                                  onClick={() => handleSoftDeleteBoard(b.id)}
                                  className="p-1.5 rounded-lg text-[var(--ab-muted)] hover:text-red-400 hover:bg-rose-500/10 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                          <p className="text-xs text-[var(--ab-muted)] line-clamp-2">{b.description}</p>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-[var(--ab-border)] text-[11px] font-mono text-[var(--ab-muted)]">
                          <span>
                            {bBrand?.name || resolvedBrandName} · {b.nodes.length}{' '}{tUi('board:workspace.nodes')}{' '}{b.groups.length}{' '}{tUi('board:workspace.groups')}{' '}</span>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectBoard(b.id);
                              setSection('canvas');
                            }}
                            className="min-h-[44px] md:min-h-0 px-2 md:px-0 inline-flex items-center text-[var(--ab-accent)] font-semibold hover:underline cursor-pointer"
                          >{tUi('board:workspace.open')}{' '}</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {section === 'deleted' && (
            <div
              data-testid="ai-board-deleted-view"
              className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 md:pt-16"
              style={{ backgroundColor: 'var(--ab-canvas-bg)' }}
            >
              <div className="max-w-4xl mx-auto space-y-4">
                <div>
                  <h1 className="text-xl font-display font-bold">{tUi('board:workspace.deletedBoards')}{trashedBoards.length})</h1>
                  <p className="text-xs text-[var(--ab-muted)] mt-0.5">{tUi('board:workspace.restoreAccidentallyTrashedBoardsOrPurge')}{' '}</p>
                </div>
                {trashedBoards.length === 0 ? (
                  <div
                    className="rounded-2xl border border-dashed border-[var(--ab-border)] p-8 text-center text-xs text-[var(--ab-muted)]"
                    style={{ backgroundColor: 'var(--ab-surface)' }}
                  >{tUi('board:workspace.trashIsEmptyAnyBoardMoved')}{' '}</div>
                ) : (
                  <div className="space-y-2.5">
                    {trashedBoards.map((b) => (
                      <div
                        key={b.id}
                        className="rounded-xl border border-[var(--ab-border)] px-4 py-3 flex items-center justify-between gap-3"
                        style={{ backgroundColor: 'var(--ab-surface)' }}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{b.title}</div>
                          <div className="text-[11px] text-[var(--ab-muted)] font-mono">
                            {b.nodes.length}{' '}{tUi('board:workspace.nodesDeleted')}{' '}{b.deletedAt ? formatShortDate(b.deletedAt, language) : tUi('board:workspace.recently')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRestoreBoard(b.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 text-xs font-semibold cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />{' '}{tUi('board:workspace.restore')}{' '}</button>
                          <button
                            type="button"
                            onClick={() => onDeleteBoard(b.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 text-xs font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />{' '}{tUi('board:workspace.purge')}{' '}</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'vault' && activeBrand && (
            <AiBoardVaultView
              items={vaultItems}
              activeBrand={activeBrand}
              onAddVaultItem={onAddVaultItem}
              onDeleteVaultItem={onDeleteVaultItem}
              onDropVaultItemOnBoard={handleDropVaultItemOnBoard}
              onOpenVaultItemAsDedicatedBoard={handleOpenVaultItemAsDedicatedBoard}
              onSelectCopilotContext={onSelectCopilotContext}
            />
          )}

          {section === 'templates' && activeBrand && (
            <AiBoardTemplatesView
              activeBrand={activeBrand}
              customTemplates={customTemplates}
              onDeleteCustomTemplate={(id) => {
                deleteCustomTemplate(id);
                showToast('Removed custom template');
              }}
              onLaunchTemplate={handleLaunchTemplate}
              onStartGuidedTour={() => setGuidedTourOpen(true)}
              onSelectCopilotContext={onSelectCopilotContext}
            />
          )}



          {section === 'studio' && activeBrand && (
            <AiBoardContentStudioView
              activeBrand={activeBrand}
              boards={activeBoards}
              activeBoardId={activeBoard?.id}
              scripts={scripts}
              carouselDecks={carouselDecks}
              calendarTasks={calendarTasks}
              ultraEcoMode={ultraEcoMode}
              studioPosts={studioPosts}
              onSaveStudioPost={saveStudioPost}
              onUpdateStudioPostStatus={updateStudioPostStatus}
              onDeleteStudioPost={deleteStudioPost}
              onOpenBoardById={(bid) => {
                onSelectBoard(bid);
                setSection('canvas');
              }}
              initialRepurposeSeed={repurposeSeed}
              onConsumeRepurposeSeed={() => setRepurposeSeed(null)}
              onSendToScriptStudio={onSendToScriptStudio}
              onSendToCarouselStudio={onSendToCarouselStudio}
              onScheduleCalendarPost={onScheduleCalendarPost}
              onSaveHooksToVault={({ title, hooks }) => {
                const nowIso = new Date().toISOString();
                onAddVaultItem({
                  id: `vault-hooks-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  brandId: activeBrand.id,
                  kind: 'hook',
                  title: title.slice(0, 120),
                  platform: 'instagram',
                  content: hooks.map((h, i) => `${i + 1}. ${h}`).join('\n'),
                  whyItWorks: 'Generated via Multi-Format Repurpose Engine',
                  tags: ['hooks', 'repurpose'],
                  createdAt: nowIso,
                  updatedAt: nowIso,
                });
                showToast('Saved hooks to Vault');
              }}
              onRescheduleCalendarTask={onRescheduleCalendarTask}
              onDropItemToBoard={handleDropStudioItemToBoard}
              onSelectCopilotContext={onSelectCopilotContext}
              onOpenExistingScript={onOpenExistingScript}
              onOpenExistingCarousel={onOpenExistingCarousel}
            />
          )}
          </div>
          {section === 'canvas' && (
            <AgentDiscoveryPanels
              activePanel={rightDockPanel}
              onClose={() => setRightDockPanel(null)}
              vaultItems={vaultItems}
              brandName={resolvedBrandName}
              activeBrandId={activeBrand?.id}
              onDropCreatorProfile={handleDropCreatorProfileFromDock}
              onDropTopPost={handleDropTopPostFromDock}
              onDropVaultItem={handleDropVaultItemOnBoard}
              onDropMetaAd={handleDropMetaAdFromDock}
              onSaveToVault={(item) => {
                onAddVaultItem(item);
                showToast('Saved to Swipe Vault');
              }}
              theme={themeMode}
            />
          )}
          {isMdViewport && desktopAgentOpen && renderEmbeddedAgentChat && (
            <aside
              data-testid="studio-embedded-ai-agent-pane"
              aria-label={tUi('board:workspace.studioAiAgent')}
              className={`hidden md:flex w-[390px] xl:w-[430px] shrink-0 border-l border-white/[0.08] bg-[#0B0E11] flex-col min-h-0 overflow-hidden ${
                section === 'canvas' && !isBoardFullscreen ? 'md:pt-[64px]' : ''
              }`}
            >
              {renderEmbeddedAgentChat()}
            </aside>
          )}
        </div>
      </div>

      {/* Drawers & Modals */}

      {activeBoard && (
        <>
          <AgentNotesDrawer
            open={notesDrawerOpen}
            onClose={() => setNotesDrawerOpen(false)}
            boardTitle={activeBoard.title}
            notes={activeBoard.notes || ''}
            onChangeNotes={(next) =>
              onUpdateBoard(activeBoard.id, (prev) => ({
                ...prev,
                notes: next,
                updatedAt: new Date().toISOString(),
              }))
            }
            theme={themeMode}
          />

          <AgentHistoryDrawer
            open={historyDrawerOpen}
            onClose={() => setHistoryDrawerOpen(false)}
            snapshots={activeBoard.versionHistory || []}
            onCreateSnapshot={(summary) => {
              onUpdateBoard(activeBoard.id, (prev) =>
                recordBoardVersionSnapshot(prev, summary, resolvedBrandName)
              );
              showToast('Saved board checkpoint to Version History');
            }}
            onRestoreSnapshot={(snapshotId) => {
              onUpdateBoard(activeBoard.id, (prev) =>
                restoreBoardVersionSnapshot(prev, snapshotId)
              );
              showToast('Restored board snapshot');
            }}
            theme={themeMode}
          />

          <AgentShareModal
            open={shareModalOpen}
            onClose={() => setShareModalOpen(false)}
            board={activeBoard}
            onUpdateShareMode={(mode) => {
              setHasSharedBoard(true);
              onUpdateBoard(activeBoard.id, (prev) => ({
                ...prev,
                shareMode: mode,
                shareSlug: prev.shareSlug || prev.id,
                updatedAt: new Date().toISOString(),
              }));
            }}
            onPublishTemplate={(payload) => {
              const base = createCustomTemplateFromBoard(activeBoard);
              saveCustomTemplate({
                ...base,
                title: payload.title,
                category: payload.category,
                tags: payload.tags,
                description: payload.description,
                isOfficial: payload.isOfficial,
              });
              showToast(`Published "${payload.title}" to Template Gallery`);
            }}
            onNotify={(msg) => {
              setHasSharedBoard(true);
              showToast(msg);
            }}
            theme={themeMode}
          />
        </>
      )}

      <AgentShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        theme={themeMode}
      />

      <AgentGuidedTourOverlay
        open={guidedTourOpen}
        onClose={() => setGuidedTourOpen(false)}
        onComplete={() => {
          setGuidedTourOpen(false);
          handleLaunchFiveStepSystem();
        }}
        theme={themeMode}
      />

      <AgentMomentumModal
        open={momentumOpen}
        onClose={() => setMomentumOpen(false)}
        tasks={momentum.tasks}
        completedCount={momentum.completedCount}
        totalCount={momentum.totalCount}
        streakDays={momentum.streakDays}
        onJumpSection={(sec) => setSection(sec)}
        theme={themeMode}
      />

      <AgentQuickSwitcherModal
        open={quickSwitcherOpen}
        onClose={() => setQuickSwitcherOpen(false)}
        boards={boards}
        onSelectBoard={(bid, focusNodeId) => {
          onSelectBoard(bid);
          setSection('canvas');
          if (focusNodeId) {
            setFocusNodeRequest({ nodeId: focusNodeId, id: Date.now() });
          }
        }}
        onCreateNewBoard={() => handleCreateBlankBoard()}
        onLaunchFiveStepSystem={handleLaunchFiveStepSystem}
        onNavigateSection={(sec) => setSection(sec)}
        theme={themeMode}
      />

      {teleprompterDraft && (
        <FilmingModeModal
          script={teleprompterDraft}
          seriesModeEnabled={false}
          onClose={() => setTeleprompterDraft(null)}
          onMarkShot={() => {
            setTeleprompterDraft(null);
            showToast('Completed Teleprompter recording session');
          }}
        />
      )}

      {/* Wave 2 Mobile OS: Board Actions MobileSheet (All 10 Desktop Utilities + Settings + Danger Zone) */}
      <MobileSheet
        open={mobileBoardActionsOpen}
        onClose={() => setMobileBoardActionsOpen(false)}
        title={tUi('board:workspace.boardActions')}
        subtitle={activeBoard?.title || tUi('board:sidebar.strategyBoard')}
        overlayId="board-actions-sheet"
        testId="mobile-board-actions-sheet"
        heightMode="auto"
      >
        <div className="p-3 space-y-4">
          <div className="space-y-1">
            <div className="px-2 text-[10px] font-mono uppercase tracking-[0.14em] text-[#7D8C96]">{tUi('board:workspace.workspaceUtilities')}{' '}</div>
            <button
              type="button"
              data-testid="mobile-board-action-all-boards"
              onClick={() => runMobileBoardAction(() => setSection('boards'))}
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <LayoutGrid className="w-4 h-4 text-[#38bdf8] shrink-0" />
              <span>{tUi('board:workspace.allBoards')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-action-repurpose"
              onClick={() =>
                runMobileBoardAction(() => setSection(section === 'studio' ? 'canvas' : 'studio'))
              }
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <Wand2 className="w-4 h-4 text-[#38bdf8] shrink-0" />
              <span>{tUi('board:workspace.repurpose')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-action-search-cards"
              onClick={() =>
                runMobileBoardAction(() => {
                  setSection('canvas');
                  setCanvasSearchToggleReq((n) => n + 1);
                })
              }
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <Search className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>{tUi('board:workspace.searchBoardCards2')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-action-board-notes"
              onClick={() =>
                runMobileBoardAction(() => {
                  setHistoryDrawerOpen(false);
                  setRightDockPanel(null);
                  setNotesDrawerOpen(true);
                })
              }
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <FileText className="w-4 h-4 text-sky-400 shrink-0" />
              <span>{tUi('board:workspace.boardNotes')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-action-version-history"
              onClick={() =>
                runMobileBoardAction(() => {
                  setNotesDrawerOpen(false);
                  setRightDockPanel(null);
                  setHistoryDrawerOpen(true);
                })
              }
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <History className="w-4 h-4 text-indigo-400 shrink-0" />
              <span>{tUi('board:workspace.versionHistory')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-action-five-step"
              onClick={() => runMobileBoardAction(() => handleLaunchFiveStepSystem())}
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#8b5cf6] shrink-0" />
              <span>{tUi('board:workspace.n5StepContentSystem')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-action-quick-switcher"
              onClick={() => runMobileBoardAction(() => setQuickSwitcherOpen(true))}
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <LayoutList className="w-4 h-4 text-[#9FB0BA] shrink-0" />
              <span>{tUi('board:workspace.quickSwitcher')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-action-share"
              onClick={() => runMobileBoardAction(() => setShareModalOpen(true))}
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-sky-400 shrink-0" />
              <span>{tUi('board:workspace.shareBoard')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-action-save-template"
              onClick={() => runMobileBoardAction(() => handleSaveBoardAsTemplate())}
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <Star className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{tUi('board:workspace.saveAsTemplate')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-action-export-md"
              onClick={() => runMobileBoardAction(() => handleExportActiveBoardMarkdown())}
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <Download className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>{tUi('board:workspace.exportMarkdown')}</span>
            </button>
          </div>

          {activeBoard && (
            <div className="space-y-1 pt-2 border-t border-white/[0.08]">
              <div className="px-2 text-[10px] font-mono uppercase tracking-[0.14em] text-[#7D8C96]">{tUi('board:workspace.boardSettings')}{' '}</div>
              <button
                type="button"
                data-testid="mobile-board-action-pin"
                onClick={() => runMobileBoardAction(() => handleTogglePinBoard(activeBoard))}
                className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
              >
                <Pin
                  className={`w-4 h-4 shrink-0 ${
                    activeBoard.pinned || activeBoard.starred
                      ? 'text-[#38bdf8] fill-[#38bdf8]'
                      : 'text-[#9FB0BA]'
                  }`}
                />
                <span>{activeBoard.pinned || activeBoard.starred ? tUi('board:auto.unpinBoard2') : tUi('board:auto.pinBoard2')}</span>
              </button>
              <button
                type="button"
                data-testid="mobile-board-action-archive"
                onClick={() => runMobileBoardAction(() => handleToggleArchiveBoard(activeBoard))}
                className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
              >
                {activeBoard.archived ? (
                  <ArchiveRestore className="w-4 h-4 text-[#38bdf8] shrink-0" />
                ) : (
                  <Archive className="w-4 h-4 text-[#9FB0BA] shrink-0" />
                )}
                <span>{activeBoard.archived ? tUi('board:auto.restoreFromArchive') : tUi('board:auto.archiveBoard')}</span>
              </button>
              <button
                type="button"
                data-testid="mobile-board-action-fullscreen"
                onClick={() => runMobileBoardAction(() => setIsBoardFullscreen((v) => !v))}
                className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
              >
                {isBoardFullscreen ? (
                  <Minimize2 className="w-4 h-4 text-[#2BB3C0] shrink-0" />
                ) : (
                  <Maximize2 className="w-4 h-4 text-[#9FB0BA] shrink-0" />
                )}
                <span>{isBoardFullscreen ? tUi('board:auto.exitFullscreen') : tUi('board:auto.fullscreenCanvas')}</span>
              </button>
            </div>
          )}

          {activeBoard && (
            <div className="space-y-1 pt-2 border-t border-white/[0.08]">
              <div className="px-2 text-[10px] font-mono uppercase tracking-[0.14em] text-rose-400/80">{tUi('board:workspace.dangerZone')}{' '}</div>
              <button
                type="button"
                data-testid="mobile-board-action-delete"
                onClick={() => runMobileBoardAction(() => handleSoftDeleteBoard(activeBoard.id))}
                className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>{tUi('board:workspace.deleteBoard')}</span>
              </button>
            </div>
          )}
        </div>
      </MobileSheet>

      {/* Wave 2 Mobile OS: Library Dock MobileSheet (Vault, Notes, Scripts, Prompts, Templates) */}
      <MobileSheet
        open={mobileLibrarySheetOpen}
        onClose={() => setMobileLibrarySheetOpen(false)}
        title={tUi('board:workspace.addFromLibrary')}
        subtitle={tUi('board:auto.dropSavedAssetsTemplatesOnto')}
        overlayId="board-library-sheet"
        testId="mobile-board-library-sheet"
        heightMode="tall"
      >
        <div className="p-3 space-y-3">
          {/* Search input */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#7D8C96] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={mobileLibrarySearch}
              onChange={(e) => setMobileLibrarySearch(e.target.value)}
              placeholder={tUi('board:auto.search2', { v1: mobileLibraryTab })}
              aria-label={tUi('board:workspace.searchLibrary')}
              className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-white/[0.1] bg-[#0B0E11] text-sm text-[#E9EEF2] placeholder:text-[#667885] focus:outline-none focus:border-[#38bdf8]"
            />
          </div>

          {/* 5 Category Tabs */}
          <div
            role="tablist"
            aria-label={tUi('board:workspace.libraryCategories')}
            className="grid grid-cols-5 gap-1 p-1 rounded-xl border border-white/[0.08] bg-[#0B0E11]"
          >
            {(
              [
                { id: 'vault', label: 'Vault', Icon: Bookmark },
                { id: 'notes', label: 'Notes', Icon: StickyNote },
                { id: 'scripts', label: 'Scripts', Icon: FileText },
                { id: 'prompts', label: 'Prompts', Icon: Terminal },
                { id: 'templates', label: 'Templates', Icon: LayoutTemplate },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = mobileLibraryTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`mobile-library-tab-${id}`}
                  onClick={() => setMobileLibraryTab(id)}
                  className={`min-h-[44px] px-1 py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#38bdf8]/18 text-[#38bdf8] border border-[#38bdf8]/35'
                      : 'text-[#8FA0AC] hover:text-[#E9EEF2]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-full">{label}</span>
                </button>
              );
            })}
          </div>

          {/* Category Lists */}
          {(() => {
            const q = mobileLibrarySearch.trim().toLowerCase();

            if (mobileLibraryTab === 'vault') {
              const items = vaultItems.filter(
                (v) =>
                  !q ||
                  (v.title || '').toLowerCase().includes(q) ||
                  (v.content || '').toLowerCase().includes(q) ||
                  (v.whyItWorks || '').toLowerCase().includes(q)
              );
              if (items.length === 0) {
                return (
                  <div className="rounded-xl border border-dashed border-white/[0.1] p-6 text-center text-xs text-[#8FA0AC]">{tUi('board:workspace.noSavedVaultItemsMatchYour')}{' '}</div>
                );
              }
              return (
                <div className="space-y-2">
                  {items.slice(0, 40).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`mobile-library-vault-item-${item.id}`}
                      onClick={() => {
                        handleDropVaultItemOnBoard(item);
                        setMobileLibrarySheetOpen(false);
                      }}
                      className="w-full min-h-[48px] text-left p-3 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:border-[#38bdf8]/50 flex items-center justify-between gap-2.5 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#E9EEF2] truncate">
                          {item.title || tUi('board:auto.savedReel')}
                        </div>
                        <div className="text-[11px] text-[#8FA0AC] line-clamp-1 mt-0.5">
                          {item.content || item.whyItWorks || item.platform || tUi('board:auto.swipeVaultItem')}
                        </div>
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#38bdf8]/15 text-[#38bdf8] text-[11px] font-semibold">
                        <Plus className="w-3.5 h-3.5" />{' '}{tUi('board:workspace.add')}{' '}</span>
                    </button>
                  ))}
                </div>
              );
            }

            if (mobileLibraryTab === 'notes') {
              const items = ideaNotes.filter(
                (n) =>
                  !q ||
                  (n.title || '').toLowerCase().includes(q) ||
                  (n.content || '').toLowerCase().includes(q)
              );
              if (items.length === 0) {
                return (
                  <div className="rounded-xl border border-dashed border-white/[0.1] p-6 text-center text-xs text-[#8FA0AC]">{tUi('board:workspace.noQuickNotesFoundCaptureA')}{' '}</div>
                );
              }
              return (
                <div className="space-y-2">
                  {items.slice(0, 40).map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      data-testid={`mobile-library-note-item-${note.id}`}
                      onClick={() => {
                        handleDropQuickNoteToBoard(note);
                        setMobileLibrarySheetOpen(false);
                      }}
                      className="w-full min-h-[48px] text-left p-3 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:border-[#38bdf8]/50 flex items-center justify-between gap-2.5 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#E9EEF2] truncate">
                          {note.title || tUi('board:auto.quickNote')}
                        </div>
                        <div className="text-[11px] text-[#8FA0AC] line-clamp-1 mt-0.5">
                          {note.content || tUi('board:auto.emptyNote')}
                        </div>
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#38bdf8]/15 text-[#38bdf8] text-[11px] font-semibold">
                        <Plus className="w-3.5 h-3.5" />{' '}{tUi('board:workspace.add')}{' '}</span>
                    </button>
                  ))}
                </div>
              );
            }

            if (mobileLibraryTab === 'scripts') {
              const items = scripts
                .filter((s) => !s.archived)
                .filter(
                  (s) =>
                    !q ||
                    (s.title || '').toLowerCase().includes(q) ||
                    (s.full_spoken_script || s.subtitle || '').toLowerCase().includes(q)
                );
              if (items.length === 0) {
                return (
                  <div className="rounded-xl border border-dashed border-white/[0.1] p-6 text-center text-xs text-[#8FA0AC]">{tUi('board:workspace.noScriptsMatchYourSearch')}{' '}</div>
                );
              }
              return (
                <div className="space-y-2">
                  {items.slice(0, 40).map((script) => (
                    <button
                      key={script.id}
                      type="button"
                      data-testid={`mobile-library-script-item-${script.id}`}
                      onClick={() => {
                        handleDropScriptToBoard(script);
                        setMobileLibrarySheetOpen(false);
                      }}
                      className="w-full min-h-[48px] text-left p-3 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:border-[#38bdf8]/50 flex items-center justify-between gap-2.5 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#E9EEF2] truncate">
                          {script.title || tUi('board:auto.untitledScript')}
                        </div>
                        <div className="text-[11px] text-[#8FA0AC] line-clamp-1 mt-0.5">
                          {script.full_spoken_script ||
                            script.timeline?.[0]?.spokenScript ||
                            script.subtitle ||
                            tUi('board:auto.scriptBlueprint')}
                        </div>
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#38bdf8]/15 text-[#38bdf8] text-[11px] font-semibold">
                        <Plus className="w-3.5 h-3.5" />{' '}{tUi('board:workspace.add')}{' '}</span>
                    </button>
                  ))}
                </div>
              );
            }

            if (mobileLibraryTab === 'prompts') {
              const allPrompts = [
                ...customPrompts.map((p) => ({ ...p, isCustom: true })),
                ...SLASH_PROMPTS,
              ].filter(
                (p) =>
                  !q ||
                  p.label.toLowerCase().includes(q) ||
                  p.command.toLowerCase().includes(q) ||
                  p.description.toLowerCase().includes(q)
              );
              return (
                <div className="space-y-2">
                  {allPrompts.map((prompt) => (
                    <div
                      key={prompt.id}
                      className="p-3 rounded-xl border border-white/[0.08] bg-white/[0.03] space-y-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-mono text-[#38bdf8]">
                            {prompt.command}
                          </span>
                          <span className="text-xs font-semibold text-[#E9EEF2] truncate">
                            {prompt.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8FA0AC] line-clamp-2 mt-0.5">
                          {prompt.description}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            handleAddPromptAsCanvasNode(prompt);
                            setMobileLibrarySheetOpen(false);
                          }}
                          className="flex-1 min-h-[44px] px-3 rounded-xl border border-white/[0.1] bg-[#0B0E11] text-xs font-semibold text-[#E9EEF2] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />{' '}{tUi('board:workspace.addCard')}{' '}</button>
                        <button
                          type="button"
                          onClick={() => {
                            handleRunPromptInChat(prompt);
                            setMobileLibrarySheetOpen(false);
                          }}
                          className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#38bdf8] text-[#0B0E11] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />{' '}{tUi('board:workspace.runAi')}{' '}</button>
                      </div>
                    </div>
                  ))}
                </div>
              );
            }

            // templates
            const allTemplates = [...customTemplates, ...BOARD_TEMPLATES].filter(
              (t) =>
                !q ||
                t.title.toLowerCase().includes(q) ||
                t.description.toLowerCase().includes(q) ||
                t.category.toLowerCase().includes(q)
            );
            return (
              <div className="space-y-2">
                {activeBoard && (
                  <button
                    type="button"
                    onClick={() => {
                      handleSaveBoardAsTemplate();
                      setMobileLibrarySheetOpen(false);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#38bdf8]/40 bg-[#38bdf8]/12 text-[#38bdf8] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Star className="w-4 h-4" />{' '}{tUi('board:workspace.saveCurrentBoardAsTemplate')}{' '}</button>
                )}
                {allTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    data-testid={`mobile-library-template-item-${tpl.id}`}
                    onClick={() => {
                      handleLaunchTemplate(tpl);
                      setMobileLibrarySheetOpen(false);
                    }}
                    className="w-full min-h-[52px] text-left p-3 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:border-[#38bdf8]/50 flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#E9EEF2] truncate">
                        {tpl.title}
                      </div>
                      <div className="text-[11px] text-[#8FA0AC] line-clamp-1 mt-0.5">
                        {tpl.description}
                      </div>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#38bdf8]/15 text-[#38bdf8] text-[11px] font-semibold">{tUi('board:workspace.use')}{' '}</span>
                  </button>
                ))}
              </div>
            );
          })()}
        </div>
      </MobileSheet>

      {/* Wave 2 Mobile OS: Recent Board / Board Card Touch Actions Sheet (replaces hover-only & 22px buttons) */}
      <MobileSheet
        open={Boolean(mobileBoardItemActionTarget)}
        onClose={() => setMobileBoardItemActionTarget(null)}
        title={mobileBoardItemActionTarget?.title || tUi('board:auto.boardOptions')}
        subtitle={tUi('board:auto.manageThisStrategyBoard')}
        overlayId="board-item-actions-sheet"
        testId="mobile-board-item-actions-sheet"
        heightMode="auto"
      >
        {mobileBoardItemActionTarget && (
          <div className="p-3 space-y-1.5">
            <button
              type="button"
              data-testid="mobile-board-item-pin-btn"
              onClick={() => {
                handleTogglePinBoard(mobileBoardItemActionTarget);
                setMobileBoardItemActionTarget(null);
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <Pin
                className={`w-4 h-4 ${
                  mobileBoardItemActionTarget.pinned || mobileBoardItemActionTarget.starred
                    ? 'text-[#38bdf8] fill-[#38bdf8]'
                    : 'text-[#9FB0BA]'
                }`}
              />
              <span>
                {mobileBoardItemActionTarget.pinned || mobileBoardItemActionTarget.starred
                  ? tUi('board:auto.unpinBoard2')
                  : tUi('board:auto.pinBoardToTop2')}
              </span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-item-archive-btn"
              onClick={() => {
                handleToggleArchiveBoard(mobileBoardItemActionTarget);
                setMobileBoardItemActionTarget(null);
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              {mobileBoardItemActionTarget.archived ? (
                <ArchiveRestore className="w-4 h-4 text-[#38bdf8]" />
              ) : (
                <Archive className="w-4 h-4 text-[#9FB0BA]" />
              )}
              <span>
                {mobileBoardItemActionTarget.archived ? tUi('board:auto.restoreFromArchive') : tUi('board:auto.archiveBoard')}
              </span>
            </button>
            <button
              type="button"
              data-testid="mobile-board-item-save-template-btn"
              onClick={() => {
                const tpl = createCustomTemplateFromBoard(mobileBoardItemActionTarget);
                saveCustomTemplate(tpl);
                showToast(`Saved "${mobileBoardItemActionTarget.title}" to Custom Templates`);
                setMobileBoardItemActionTarget(null);
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#E9EEF2] hover:bg-white/[0.06] cursor-pointer"
            >
              <Star className="w-4 h-4 text-emerald-400" />
              <span>{tUi('board:workspace.saveAsTemplate')}</span>
            </button>
            <div className="my-1 h-px bg-white/[0.08]" />
            <button
              type="button"
              data-testid="mobile-board-item-delete-btn"
              onClick={() => {
                handleSoftDeleteBoard(mobileBoardItemActionTarget.id);
                setMobileBoardItemActionTarget(null);
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>{tUi('board:workspace.moveBoardToTrash2')}</span>
            </button>
          </div>
        )}
      </MobileSheet>
    </div>
  );
};
