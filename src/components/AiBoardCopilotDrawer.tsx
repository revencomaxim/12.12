import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { LAYER_CLASS } from '../utils/layerScale';
import { useOverlay } from './OverlayPortal';
import { formatBrandDnaSystemBlock } from '../utils/brandDnaUtils';
import { lockWorkspaceBackgroundScroll } from '../utils/videoDetailsSheetUtils';
import { useVisualViewport } from '../hooks/useVisualViewport';
import { ObsidianSelect, type ObsidianSelectOption } from './ObsidianSelect';
import {
  clampSwipeDragOffset,
  resolveSwipeDrawerSnap,
} from '../utils/swipeDrawerUtils';
import {
  AlertTriangle,
  Archive,
  ArrowUp,
  BookmarkPlus,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  Film,
  GraduationCap,
  History,
  Layers,
  LayoutGrid,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Pin,
  Play,
  Plus,
  Quote,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  TrendingUp,
  Undo2,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  AiCustomSkill,
  BrandProfile,
  ChatFocusPreset,
  CopilotSelectedContext,
  CopilotWorkspaceAction,
  ReadyProjectPayload,
  ReferenceVideoItem,
  SlashPromptItem,
  VaultItem,
  WebCitation,
} from '../types/aiBoard';
import { getLocalizedSlashPrompts, SLASH_PROMPTS } from '../data/aiBoardTemplates';
import { ProductionFormat, ReasoningLevel } from '../types/script';
import { aiFetch } from '../utils/aiClientUtils';
import {
  applyInlineTriggerSelection,
  convertReferenceVideoToVaultItem,
  detectInlineTrigger,
} from '../utils/aiBoardUtils';
import type { CreatorProfile } from '../utils/onboardingUtils';
import {
  AGENT_MEMORY_GROUP_META,
  countCreatorMemoryRules,
  createEmptyCreatorMemoryStore,
  groupCreatorMemoryForAgentModal,
  mapAgentUiGroupToCategory,
  mergeCreatorMemoryDeterministic,
  sanitizeCreatorMemoryStore,
  type AgentMemoryUiGroup,
  type CreatorMemoryRule,
  type CreatorMemoryStore,
} from '../utils/creatorMemoryUtils';
import type {
  CopilotActiveViewContext,
  CopilotAgentStepEvent,
  CopilotPendingConfirmation,
  NextMoveActionChip,
} from '../utils/copilotAgentUtils';
import type { CopilotStructuredMutation } from '../services/copilotCrossAppAgent';
import {
  buildAdaptiveCopilotSuggestions,
  buildAdaptiveQuickCommands,
  CopilotIdeaTabSnapshot,
  CopilotSuggestionCard,
  createFreshIdeaTabSnapshot,
} from '../utils/copilotSuggestions';
import { computeAutoResizeHeight } from '../utils/autoResizeUtils';
import {
  filterWorkspaceMentions,
  resolveMentionedWorkspaceContext,
  type WorkspaceMentionCategoryId,
  type WorkspaceMentionItem,
} from '../utils/workspaceMentionsUtils';
import { AgentMentionPopover } from './AgentMentionPopover';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { LinkedContextTray } from './LinkedContextTray';
import { AgentActionReceiptsCard } from './AgentActionReceiptsCard';
import {
  dispatchAgentUiCommand,
  emitActionsExecutedEvents,
  emitEcosystemEvent,
  getLiveWorkspaceState,
  linkAssetToAgent,
  subscribeEcosystemEvent,
  useLinkedAgentAssets,
  type AgentActionReceiptItem,
  type EcosystemDomainEvent,
} from '../utils/ecosystemBus';
import {
  ensureProactiveNudgeBusSubscription,
  fetchProactiveDirectorNudges,
  filterVisibleDirectorNudges,
  getCachedProactiveNudges,
  getDismissedDirectorNudgeIds,
  invalidateProactiveNudgeClientCache,
  subscribeProactiveNudgeUpdates,
  type ProactiveNudgeChip,
} from '../utils/proactiveNudgesClient';
import {
  mergeHybridWorkspaceSearchResults,
  parseAtMentionTrigger,
  shouldIsolateBoardContextForLinkedAssets,
  stripAtMentionToken,
  type WorkspaceSearchMatch,
  type WorkspaceSearchTypeFilter,
} from '../utils/rootNetworkUtils';
import { mergeCleanBoardMentionAssets } from '../utils/aiBoardNodeActions';
import { StructuredAiMessage } from './StructuredAiMessage';
import {
  ActiveProjectCopilotContext,
  COPILOT_QUICK_MODES,
  getLocalizedCopilotQuickModes,
  CopilotQuickModeId,
  getCopilotQuickMode,
} from '../utils/todayHqUtils';
import {
  detectDoneToScriptCommand,
  isMetaConfirmationMessage,
  resolveScriptSourceFromMessages,
} from '../utils/chatToScriptUtils';
import {
  classifyCopilotIntent,
  formatMonochromeVideoMetrics,
  mapCopilotToolToMinimalPhase,
  shouldShowCopilotReplyActions,
  type CopilotContextScope,
  type VideoSearchRetryChip,
} from '../utils/copilotDiscoveryUtils';
import {
  PRODUCTION_FORMAT_META,
  buildReadyProjectDisplayText,
  normalizeReadyProjectPayload,
} from '../utils/productionFormatUtils';
import {
  buildAgentMigrationFlagKey,
  buildFallbackThreadTitle,
  createNewAgentThread,
  groupThreadsByDateBucket,
  loadActiveAgentThreadId,
  loadAgentThreadsFromStorage,
  saveAgentThreadsToStorage,
  type PersistedAgentMessage,
  type PersistedAgentThread,
} from '../utils/copilotThreadUtils';
import { extractDraftableScriptFromReply } from '../utils/agentWriteGuard';
import type { AgentScriptFormat } from '../types/script';
import {
  ALL_AGENT_SCRIPT_FORMATS,
  extractTypedScriptFromAssistantText,
  formatApprovedBriefPrompt,
  formatApprovedBriefToBoardMarkdown,
  getLocalizedAgentScriptFormatMeta,
  isLikelyScriptDraftReply,
  localizeAgentChipText,
  mapAgentFormatToProductionFormat,
  resolveBoardContextScope,
  validateStructuredScriptImport,
  type ApprovedStrategyBrief,
  type BoardContextScope,
  type BrainstormBriefCardData,
  type SelectedBoardCardSummary,
  type TypedAgentScriptPayload,
} from '../utils/agentScriptPipelineUtils';
import { BrainstormBriefCard } from './BrainstormBriefCard';
import {
  InspirationAnalyzingBanner,
  type StudioInspirationStatus,
} from './CircularAnalyzingBadge';
import {
  detectBusinessDetailsInUserMessage,
  type InspirationAnalysisResult,
  type MissingBusinessField,
} from '../utils/creatorNervousSystem';
import type { CanonicalWorkspaceSnapshot } from '../utils/agentWorkspaceSnapshot';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import type {
  BrainPreferenceProposal,
  UpdatedBrainPreferencesPayload,
} from '../constants/brainPreferences';
import {
  BrainPreferenceConfirmCard,
  type BrainPreferenceCardState,
} from './BrainPreferenceConfirmCard';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getIntlLocale } from '../i18n/formatters';

export interface CopilotChainStep {
  batchId?: string;
  stepIndex: number;
  totalSteps: number;
  label: string;
  status: 'running' | 'done' | 'failed';
  toolName?: string;
  error?: string;
  entity?: {
    type: string;
    id: string;
    title: string;
    navigateTarget?: Record<string, unknown>;
  };
}

export interface CopilotFollowUpChip {
  id: string;
  label: string;
  prompt: string;
}

interface EpisodicMemoryItem {
  id: string;
  category: string;
  fact_key: string;
  fact_text: string;
  confidence: number;
  expires_at?: string | null;
  updated_at?: string;
}

function isUuidLike(raw: string | null | undefined): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(raw || '').trim());
}

interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  reasoningLevel: ReasoningLevel;
  discoveredVideos?: ReferenceVideoItem[];
  citations?: WebCitation[];
  executedActions?: CopilotWorkspaceAction[];
  actionsExecuted?: AgentActionReceiptItem[];
  steps?: CopilotAgentStepEvent[];
  chainSteps?: CopilotChainStep[];
  followUpChips?: CopilotFollowUpChip[];
  mutations?: CopilotStructuredMutation[];
  pendingConfirmations?: CopilotPendingConfirmation[];
  resolvedConfirmations?: Record<string, 'confirmed' | 'cancelled'>;
  proposedPreferences?: BrainPreferenceProposal[];
  committedPreferences?: BrainPreferenceProposal[];
  preferenceCardState?: BrainPreferenceCardState;
  nextMoveChips?: NextMoveActionChip[];
  retrySearchChips?: VideoSearchRetryChip[];
  isErrorOrFallback?: boolean;
  videoSearchZeroResults?: boolean;
  undoSnapshotId?: string;
  undoLabel?: string;
  undoBatchId?: string;
  undoActionCount?: number;
  undone?: boolean;
  undoConflictNotice?: string;
  isStreaming?: boolean;
  wasStopped?: boolean;
  imageDataUrl?: string;
  brainstormBrief?: BrainstormBriefCardData;
  briefLocked?: boolean;
  structuredScript?: TypedAgentScriptPayload;
  reasoningIntent?: string;
  suppressActionCards?: boolean;
  createdAt: string;
}

interface AiBoardCopilotDrawerProps {
  variant?: 'sheet' | 'embedded';
  isOpen: boolean;
  onOpen?: () => void;
  hideFloatingTrigger?: boolean;
  activeBrand: BrandProfile;
  creatorProfile?: CreatorProfile | null;
  creatorMemory?: CreatorMemoryStore | null;
  onUpdateCreatorMemory?: (next: CreatorMemoryStore) => void;
  cameraGear?: string;
  userId?: string;
  activeProfileId?: string;
  activeProfileName?: string;
  onApplyBrainPreferencesUpdate?: (
    profileId: string,
    updated: UpdatedBrainPreferencesPayload
  ) => void;
  activeViewContext?: CopilotActiveViewContext | null;
  brands?: BrandProfile[];
  onSelectBrand?: (brandId: string) => void;
  reasoningLevel: ReasoningLevel;
  onChangeReasoningLevel: (level: ReasoningLevel) => void;
  activeViewLabel: string;
  activeViewKey?: string;
  selectedContext: CopilotSelectedContext | null;
  onClearSelectedContext: () => void;
  selectedBoardCards?: SelectedBoardCardSummary[];
  allBoardCards?: SelectedBoardCardSummary[];
  recentActions: string[];
  workspaceSummary: string;
  customSkills?: AiCustomSkill[];
  activeSkillId?: string | null;
  onSelectSkill?: (skillId: string | null) => void;
  onOpenSkillTrainer?: () => void;
  onClose: () => void;
  onSendVideoToInspiration?: (video: ReferenceVideoItem) => void;
  onSaveToVault?: (item: VaultItem) => void;
  onDropReplyToBoard?: (title: string, content: string) => void;
  onCreateIdeaNoteFromCopilot?: (title: string, content: string) => void;
  onCreateScriptFromCopilot?: (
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
  onCreateCarouselFromCopilot?: (title: string, content: string) => void;
  onCreateStudioPostFromCopilot?: (title: string, content: string) => void;
  onExecuteWorkspaceActions?: (actions: CopilotWorkspaceAction[]) => void;
  onApplyAgentMutations?: (
    mutations: CopilotStructuredMutation[]
  ) => { undoSnapshotId?: string; undoLabel?: string } | void;
  onUndoAgentEdit?: (
    undoSnapshotId: string
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string } | void;
  onNavigateAssetLink?: (link: CopilotStructuredMutation['assetLink']) => void;
  onOpenActionReceipt?: (receipt: AgentActionReceiptItem) => void;
  onConfirmPendingDestructiveAction?: (confirmItem: CopilotPendingConfirmation) => void;
  onTriggerNextMoveChip?: (chip: NextMoveActionChip) => void;
  customPrompts?: SlashPromptItem[];
  onSaveCustomPrompt?: (prompt: SlashPromptItem) => void;
  onDeleteCustomPrompt?: (id: string) => void;
  workspaceMentionCatalog?: WorkspaceMentionItem[];
  localSearchAssets?: WorkspaceSearchMatch[];
  advancedMode?: boolean;
  activeProjectContext?: ActiveProjectCopilotContext | null;
  pendingModeRequest?: {
    id: number;
    mode: CopilotQuickModeId;
    autoPrompt?: string;
    draftPrefill?: string;
  } | null;
  onConsumePendingModeRequest?: () => void;
  inspirationStatus?: StudioInspirationStatus | null;
  onRetryInspirationAnalysis?: () => void;
  pendingAssistantStarter?: {
    requestId: string;
    text: string;
    reelTitle: string;
    creatorHandle?: string;
    analysis?: InspirationAnalysisResult | null;
  } | null;
  onConsumePendingAssistantStarter?: () => void;
  creatorNervousSystemPrompt?: string;
  referenceFormatFidelityPrompt?: string;
  missingBusinessFields?: MissingBusinessField[];
  onSaveChatDetailsToCreatorDna?: (detailsText: string) => void;
  canonicalWorkspaceSnapshot?: CanonicalWorkspaceSnapshot | null;
  workspaceSnapshotData?: Record<string, any> | null;
  activePersonalization?: CreatorPersonalization | null;
}

const FOCUS_OPTIONS: Array<{ id: ChatFocusPreset; label: string }> = [
  { id: 'poppy-balanced', label: 'Agent Balanced' },
  { id: 'hook-specialist', label: 'Hook Specialist' },
  { id: 'deep-strategist', label: 'Deep Strategist' },
  { id: 'voice-match', label: 'Strict Voice Match' },
];

export const AiBoardCopilotDrawer: React.FC<AiBoardCopilotDrawerProps> = ({
  variant = 'sheet',
  isOpen,
  onOpen,
  hideFloatingTrigger = false,
  activeBrand,
  creatorProfile = null,
  creatorMemory = null,
  onUpdateCreatorMemory,
  cameraGear = '',
  userId = 'guest',
  activeProfileId = 'default',
  activeProfileName,
  onApplyBrainPreferencesUpdate,
  activeViewContext = null,
  brands = [],
  onSelectBrand,
  reasoningLevel,
  onChangeReasoningLevel,
  activeViewLabel,
  activeViewKey,
  selectedContext,
  onClearSelectedContext,
  selectedBoardCards = [],
  allBoardCards = [],
  recentActions,
  workspaceSummary,
  customSkills = [],
  activeSkillId = null,
  onSelectSkill,
  onOpenSkillTrainer,
  onClose,
  onSendVideoToInspiration,
  onSaveToVault,
  onDropReplyToBoard,
  onCreateIdeaNoteFromCopilot,
  onCreateScriptFromCopilot,
  onCreateCarouselFromCopilot,
  onCreateStudioPostFromCopilot,
  onExecuteWorkspaceActions,
  onApplyAgentMutations,
  onUndoAgentEdit,
  onNavigateAssetLink,
  onOpenActionReceipt,
  onConfirmPendingDestructiveAction,
  onTriggerNextMoveChip,
  customPrompts = [],
  onSaveCustomPrompt,
  onDeleteCustomPrompt,
  workspaceMentionCatalog = [],
  localSearchAssets = [],
  advancedMode = false,
  activeProjectContext = null,
  pendingModeRequest = null,
  onConsumePendingModeRequest,
  inspirationStatus = null,
  onRetryInspirationAnalysis,
  pendingAssistantStarter = null,
  onConsumePendingAssistantStarter,
  creatorNervousSystemPrompt = '',
  referenceFormatFidelityPrompt = '',
  missingBusinessFields = [],
  onSaveChatDetailsToCreatorDna,
  canonicalWorkspaceSnapshot = null,
  workspaceSnapshotData = null,
  activePersonalization = null,
}) => {
  useRequireNamespace('board');
  const { t: tUi, language: uiLanguage } = useLanguage();
  const formatExecutedActionType = useCallback(
    (actionType: string): string => {
      const normalized = String(actionType || '').trim().toLowerCase();
      const mapKey: Record<string, string> = {
        create_script: 'board:copilotDrawer.actionTypes.createScript',
        update_script: 'board:copilotDrawer.actionTypes.updateScript',
        create_note: 'board:copilotDrawer.actionTypes.createNote',
        update_note: 'board:copilotDrawer.actionTypes.updateNote',
        delete_note: 'board:copilotDrawer.actionTypes.deleteNote',
        schedule_task: 'board:copilotDrawer.actionTypes.scheduleTask',
        create_calendar_task: 'board:copilotDrawer.actionTypes.scheduleTask',
        update_calendar_task: 'board:copilotDrawer.actionTypes.updateTask',
        complete_calendar_task: 'board:copilotDrawer.actionTypes.completeTask',
        add_board_node: 'board:copilotDrawer.actionTypes.addBoardNode',
        create_node: 'board:copilotDrawer.actionTypes.addBoardNode',
        update_node: 'board:copilotDrawer.actionTypes.updateNode',
        group_nodes: 'board:copilotDrawer.actionTypes.groupNodes',
        save_hook: 'board:copilotDrawer.actionTypes.saveHook',
        save_to_vault: 'board:copilotDrawer.actionTypes.saveToVault',
        update_dna: 'board:copilotDrawer.actionTypes.updateDna',
      };
      const k = mapKey[normalized];
      if (k) {
        const translated = tUi(k);
        if (translated && translated !== k) return translated;
      }
      return tUi('board:copilotDrawer.actionTypes.workspaceAction');
    },
    [tUi]
  );
  const [threads, setThreads] = useState<PersistedAgentThread[]>(() => {
    const loaded = loadAgentThreadsFromStorage(userId, activeProfileId);
    if (loaded.length > 0) return loaded;
    return [createNewAgentThread({ userId, contextScope: 'auto' })];
  });
  const [threadId, setThreadId] = useState<string>(() => {
    const loaded = loadAgentThreadsFromStorage(userId, activeProfileId);
    const savedActive = loadActiveAgentThreadId(userId, activeProfileId);
    if (savedActive && loaded.some((t) => t.id === savedActive)) return savedActive;
    return loaded[0]?.id || `agent-thread-${Date.now()}`;
  });
  const [messages, setMessages] = useState<CopilotMessage[]>(() => {
    const loaded = loadAgentThreadsFromStorage(userId, activeProfileId);
    const savedActive = loadActiveAgentThreadId(userId, activeProfileId);
    const match = loaded.find((t) => t.id === savedActive) || loaded[0];
    return match ? (match.messages as CopilotMessage[]) : [];
  });
  const [rollingSummary, setRollingSummary] = useState<string>(() => {
    const loaded = loadAgentThreadsFromStorage(userId, activeProfileId);
    const savedActive = loadActiveAgentThreadId(userId, activeProfileId);
    const match = loaded.find((t) => t.id === savedActive) || loaded[0];
    return match?.rollingSummary || '';
  });
  const [draft, setDraft] = useState('');
  const [caretPos, setCaretPos] = useState(0);
  const [focusPreset, setFocusPreset] = useState<ChatFocusPreset>('poppy-balanced');
  const [quickMode, setQuickMode] = useState<CopilotQuickModeId>('general');
  const [contextScope, setContextScope] = useState<CopilotContextScope>(() => {
    const loaded = loadAgentThreadsFromStorage(userId, activeProfileId);
    const savedActive = loadActiveAgentThreadId(userId, activeProfileId);
    const match = loaded.find((t) => t.id === savedActive) || loaded[0];
    return match?.contextScope || 'auto';
  });
  const [boardScopeManualOverride, setBoardScopeManualOverride] =
    useState<BoardContextScope | null>(null);
  const [brainstormMode, setBrainstormMode] = useState(false);
  const [approvedBrief, setApprovedBrief] = useState<ApprovedStrategyBrief | null>(null);
  const [messageFormatOverrides, setMessageFormatOverrides] = useState<
    Record<string, AgentScriptFormat>
  >({});
  const [openFormatDropdownMsgId, setOpenFormatDropdownMsgId] = useState<string | null>(null);
  const [savedDnaMsgIds, setSavedDnaMsgIds] = useState<Record<string, boolean>>({});
  const [savedDraftMsgIds, setSavedDraftMsgIds] = useState<Record<string, boolean>>({});
  const [undoingMsgId, setUndoingMsgId] = useState<string | null>(null);
  const [undoErrorByMsgId, setUndoErrorByMsgId] = useState<Record<string, string>>({});
  const consumedStarterIdRef = useRef<string | null>(null);
  const prevSelectedBoardCountRef = useRef<number>(selectedBoardCards.length);

  useEffect(() => {
    if (!pendingAssistantStarter) return;
    if (consumedStarterIdRef.current === pendingAssistantStarter.requestId) return;
    consumedStarterIdRef.current = pendingAssistantStarter.requestId;

    const nowIso = new Date().toISOString();
    const cleanHandle = pendingAssistantStarter.creatorHandle
      ? pendingAssistantStarter.creatorHandle.startsWith('@')
        ? pendingAssistantStarter.creatorHandle
        : `@${pendingAssistantStarter.creatorHandle}`
      : '';
    const threadTitle = cleanHandle
      ? `Adapt ${cleanHandle}: ${pendingAssistantStarter.reelTitle}`.slice(0, 56)
      : `Adapt: ${pendingAssistantStarter.reelTitle}`.slice(0, 56);

    const starterMsg: CopilotMessage = {
      id: `a-adapt-${pendingAssistantStarter.requestId}`,
      role: 'assistant',
      text: pendingAssistantStarter.text,
      reasoningLevel,
      createdAt: nowIso,
    };

    const freshThread: PersistedAgentThread = {
      ...createNewAgentThread({ userId, contextScope: 'auto' }),
      title: threadTitle,
      autoTitled: true,
      messages: [starterMsg] as unknown as PersistedAgentMessage[],
      updatedAt: nowIso,
    };

    setThreads((prev) => {
      const next = [freshThread, ...prev].slice(0, 40);
      saveAgentThreadsToStorage(userId, next, freshThread.id, activeProfileId);
      return next;
    });
    setThreadId(freshThread.id);
    setMessages([starterMsg]);
    setRollingSummary('');
    setContextScope('auto');
    setBoardScopeManualOverride(null);
    setErrorMsg(null);
    setHistoryOpen(false);
    setMemoryOpen(false);
    setSettingsPopoverOpen(false);
    setActiveTabId('chat');
    onConsumePendingAssistantStarter?.();

    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    });
  }, [pendingAssistantStarter, reasoningLevel, userId, activeProfileId, onConsumePendingAssistantStarter]);

  useEffect(() => {
    const prevCount = prevSelectedBoardCountRef.current;
    prevSelectedBoardCountRef.current = selectedBoardCards.length;
    if (prevCount === 0 && selectedBoardCards.length > 0 && boardScopeManualOverride === 'chat_only') {
      setBoardScopeManualOverride(null);
    }
    if (selectedBoardCards.length === 0 && boardScopeManualOverride === 'selected') {
      setBoardScopeManualOverride(null);
    }
  }, [selectedBoardCards.length, boardScopeManualOverride]);

  const effectiveBoardScope = resolveBoardContextScope({
    selectedCardCount: selectedBoardCards.length,
    manualOverride: boardScopeManualOverride,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [newMemoryGroup, setNewMemoryGroup] = useState<AgentMemoryUiGroup>('rules_preferences');
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryPinned, setNewMemoryPinned] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleText, setEditingRuleText] = useState('');
  const [confirmClearMemory, setConfirmClearMemory] = useState(false);
  const [episodicMemories, setEpisodicMemories] = useState<EpisodicMemoryItem[]>([]);
  const [loadingEpisodicMemories, setLoadingEpisodicMemories] = useState(false);
  const [dismissingMemoryId, setDismissingMemoryId] = useState<string | null>(null);
  const [proactiveNudges, setProactiveNudges] = useState<ProactiveNudgeChip[]>([]);
  const [nudgeCacheVersion, setNudgeCacheVersion] = useState(0);
  const [serverUndoingBatchId, setServerUndoingBatchId] = useState<string | null>(null);
  const [attachmentImageDataUrl, setAttachmentImageDataUrl] = useState<string | null>(null);
  const [savedVaultIds, setSavedVaultIds] = useState<Record<string, boolean>>({});
  const [isSending, setIsSending] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [freshTabs, setFreshTabs] = useState<CopilotIdeaTabSnapshot[]>([]);
  const [activeTabId, setActiveTabId] = useState<'contextual' | 'chat' | string>(() => {
    const loaded = loadAgentThreadsFromStorage(userId, activeProfileId);
    const savedActive = loadActiveAgentThreadId(userId, activeProfileId);
    const match = loaded.find((t) => t.id === savedActive) || loaded[0];
    return match && match.messages.length > 0 ? 'chat' : 'contextual';
  });
  const [slashDrawerOpen, setSlashDrawerOpen] = useState(false);
  const [slashPopoverTab, setSlashPopoverTab] = useState<'actions' | 'ideas' | 'prompts'>('actions');
  const [settingsPopoverOpen, setSettingsPopoverOpen] = useState(false);
  const [contextPopoverOpen, setContextPopoverOpen] = useState(false);
  const [slashHighlightIdx, setSlashHighlightIdx] = useState(0);
  const [mentionCategory, setMentionCategory] = useState<WorkspaceMentionCategoryId | null>(null);
  const [mentionSubType, setMentionSubType] = useState<string | null>(null);
  const [mentionHighlightIdx, setMentionHighlightIdx] = useState(0);
  const [newPromptOpen, setNewPromptOpen] = useState(false);
  const [newPromptCommand, setNewPromptCommand] = useState('');
  const [newPromptLabel, setNewPromptLabel] = useState('');
  const [newPromptText, setNewPromptText] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const settingsPopoverRef = useRef<HTMLDivElement | null>(null);
  const contextPopoverRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<{ stop?: () => void } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeStreamMsgIdRef = useRef<string | null>(null);
  const hydratedScopeRef = useRef<string>(`${userId}:${activeProfileId}`);
  const isSheetMode = variant === 'sheet';

  useOverlay('ai-board-copilot-drawer', 'drawer', isSheetMode && isOpen);

  useEffect(() => {
    if (!isOpen) {
      setSlashDrawerOpen(false);
      setSettingsPopoverOpen(false);
      setContextPopoverOpen(false);
      setNewPromptOpen(false);
      setHistoryOpen(false);
      setMemoryOpen(false);
    } else if (isSheetMode) {
      // Refresh latest threads from scoped storage when opening sheet so Studio <-> Sheet stay in sync
      const loaded = loadAgentThreadsFromStorage(userId, activeProfileId);
      if (loaded.length > 0) {
        const savedActive = loadActiveAgentThreadId(userId, activeProfileId);
        const target = loaded.find((t) => t.id === savedActive) || loaded[0];
        setThreads(loaded);
        setThreadId(target.id);
        setMessages((target.messages as CopilotMessage[]) || []);
        setRollingSummary(target.rollingSummary || '');
        setContextScope(target.contextScope || 'auto');
        setActiveTabId(target.messages.length > 0 ? 'chat' : 'contextual');
      } else {
        const fresh = createNewAgentThread({ userId, contextScope: 'auto' });
        setThreads([fresh]);
        setThreadId(fresh.id);
        setMessages([]);
        setRollingSummary('');
        setContextScope('auto');
        setActiveTabId('contextual');
      }
    }
  }, [isOpen, isSheetMode, userId, activeProfileId]);

  // True iOS Safari background scroll lock while global sheet is open
  useEffect(() => {
    if (!isSheetMode || !isOpen) return;
    const unlock = lockWorkspaceBackgroundScroll();
    return () => unlock();
  }, [isSheetMode, isOpen]);

  // Close popovers on outside click
  useEffect(() => {
    if (!settingsPopoverOpen && !contextPopoverOpen) return;
    const handlePointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (
        settingsPopoverOpen &&
        settingsPopoverRef.current &&
        target &&
        !settingsPopoverRef.current.contains(target)
      ) {
        setSettingsPopoverOpen(false);
      }
      if (
        contextPopoverOpen &&
        contextPopoverRef.current &&
        target &&
        !contextPopoverRef.current.contains(target)
      ) {
        setContextPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [settingsPopoverOpen, contextPopoverOpen]);

  // Escape closes active popover first, or closes sheet cleanly
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (settingsPopoverOpen) {
        ev.preventDefault();
        setSettingsPopoverOpen(false);
        return;
      }
      if (contextPopoverOpen) {
        ev.preventDefault();
        setContextPopoverOpen(false);
        return;
      }
      if (slashDrawerOpen) {
        ev.preventDefault();
        setSlashDrawerOpen(false);
        setNewPromptOpen(false);
        return;
      }
      if (historyOpen) {
        ev.preventDefault();
        setHistoryOpen(false);
        return;
      }
      if (memoryOpen) {
        ev.preventDefault();
        setMemoryOpen(false);
        return;
      }
      if (isSheetMode) {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    isSheetMode,
    settingsPopoverOpen,
    contextPopoverOpen,
    slashDrawerOpen,
    historyOpen,
    memoryOpen,
    onClose,
  ]);

  // Switch stored threads cleanly whenever active (userId, activeProfileId) scope changes
  useEffect(() => {
    const scopeKey = `${userId}:${activeProfileId}`;
    if (hydratedScopeRef.current === scopeKey) return;
    hydratedScopeRef.current = scopeKey;
    const loaded = loadAgentThreadsFromStorage(userId, activeProfileId);
    const nextThreads =
      loaded.length > 0 ? loaded : [createNewAgentThread({ userId, contextScope: 'auto' })];
    const savedActive = loadActiveAgentThreadId(userId, activeProfileId);
    const target = nextThreads.find((t) => t.id === savedActive) || nextThreads[0];
    setThreads(nextThreads);
    setThreadId(target.id);
    setMessages((target.messages as CopilotMessage[]) || []);
    setRollingSummary(target.rollingSummary || '');
    setContextScope(target.contextScope || 'auto');
    setActiveTabId(target.messages.length > 0 ? 'chat' : 'contextual');
    setApprovedBrief(null);
    setErrorMsg(null);
    setUndoErrorByMsgId({});
    setSavedDraftMsgIds({});
    setHistoryOpen(false);
  }, [userId, activeProfileId]);

  // Persist active thread updates to (userId, activeProfileId)-scoped localStorage
  useEffect(() => {
    const nonStreamingMsgs: PersistedAgentMessage[] = messages
      .filter((m) => !m.isStreaming)
      .map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        reasoningLevel: m.reasoningLevel,
        ...(m.executedActions ? { executedActions: m.executedActions } : {}),
        ...(m.mutations ? { mutations: m.mutations } : {}),
        ...(m.citations ? { citations: m.citations } : {}),
        ...(m.discoveredVideos ? { discoveredVideos: m.discoveredVideos } : {}),
        ...(m.undoBatchId ? { undoBatchId: m.undoBatchId } : {}),
        ...(typeof m.undoActionCount === 'number' && m.undoActionCount > 0
          ? { undoActionCount: m.undoActionCount }
          : {}),
        ...(m.undone ? { undone: true } : {}),
        ...(m.undoConflictNotice ? { undoConflictNotice: m.undoConflictNotice } : {}),
        ...(m.wasStopped ? { wasStopped: true } : {}),
        createdAt: m.createdAt,
      }));
    const firstUserText = nonStreamingMsgs.find((m) => m.role === 'user')?.text || '';
    const nowIso = new Date().toISOString();

    setThreads((prev) => {
      const idx = prev.findIndex((t) => t.id === threadId);
      const base =
        idx >= 0
          ? prev[idx]
          : createNewAgentThread({ userId, contextScope, quickMode });
      const derivedTitle =
        base.title === 'New Chat' && firstUserText
          ? buildFallbackThreadTitle(firstUserText)
          : base.title;
      const updatedThread: PersistedAgentThread = {
        ...base,
        id: threadId,
        userId,
        title: derivedTitle,
        contextScope,
        quickMode,
        rollingSummary,
        messages: nonStreamingMsgs,
        updatedAt:
          nonStreamingMsgs.length !== base.messages.length ? nowIso : base.updatedAt,
      };
      const nextList =
        idx >= 0
          ? prev.map((t, i) => (i === idx ? updatedThread : t))
          : [updatedThread, ...prev];
      saveAgentThreadsToStorage(userId, nextList, threadId, activeProfileId);
      return nextList;
    });
  }, [messages, rollingSummary, contextScope, quickMode, threadId, userId, activeProfileId]);

  const loadCloudMessagesForThread = useCallback(
    async (cloudId: string, localThreadId: string) => {
      if (!cloudId || !isUuidLike(cloudId)) return;
      try {
        const resp = await aiFetch(
          `/api/copilot/threads/${encodeURIComponent(cloudId)}/messages?limit=50`,
          { method: 'GET' }
        );
        if (!resp.ok) return;
        const data = await resp.json();
        if (!data?.ok || !Array.isArray(data.messages)) return;
        const hydrated: CopilotMessage[] = data.messages.map((row: any) => {
          const receipts = Array.isArray(row.receipts_json) ? row.receipts_json : [];
          const steps = Array.isArray(row.steps_json) ? row.steps_json : [];
          const actionCount = receipts.length > 0 ? receipts.length : row.undo_batch_id ? 1 : 0;
          return {
            id: String(row.client_message_id || row.id),
            role: row.role === 'user' ? 'user' : 'assistant',
            text: String(row.content || ''),
            reasoningLevel: 'MEDIUM' as ReasoningLevel,
            ...(steps.length > 0 ? { steps } : {}),
            ...(row.undo_batch_id ? { undoBatchId: String(row.undo_batch_id), undoActionCount: actionCount } : {}),
            ...(receipts.length > 0 ? { actionsExecuted: receipts } : {}),
            createdAt: String(row.created_at || new Date().toISOString()),
          };
        });
        setThreads((prev) => {
          const updated = prev.map((t) =>
            t.id === localThreadId || t.cloudThreadId === cloudId
              ? {
                  ...t,
                  cloudThreadId: cloudId,
                  title: data.thread?.title || t.title,
                  rollingSummary: data.thread?.rolling_summary || t.rollingSummary,
                  messageCount: hydrated.length,
                  messages: hydrated as PersistedAgentMessage[],
                }
              : t
          );
          saveAgentThreadsToStorage(userId, updated, localThreadId, activeProfileId);
          return updated;
        });
        setThreadId((curr) => {
          if (curr === localThreadId || curr === cloudId) {
            setMessages(hydrated);
            if (hydrated.length > 0) setActiveTabId('chat');
            if (typeof data.thread?.rolling_summary === 'string') {
              setRollingSummary(data.thread.rolling_summary);
            }
          }
          return curr;
        });
      } catch {
        // Keep local fallback silently when offline
      }
    },
    [userId, activeProfileId]
  );

  // Phase 3: Silent once-per-(userId, profileId) localStorage migration + Cloud Thread Hydration
  useEffect(() => {
    if (!isOpen || !userId) return;
    let cancelled = false;
    const isAuthenticatedUser = Boolean(userId && !userId.startsWith('guest'));
    const migrationFlagKey = buildAgentMigrationFlagKey(userId, activeProfileId);

    void (async () => {
      try {
        // 1) Silent once-per-scope migration (NEVER migrates guest threads into an authenticated user!)
        if (isAuthenticatedUser && typeof window !== 'undefined') {
          const alreadyMigrated = window.localStorage.getItem(migrationFlagKey) === '1';
          if (!alreadyMigrated) {
            const localScopedThreads = loadAgentThreadsFromStorage(userId, activeProfileId).filter(
              (t) => t.userId === userId && t.messages.length > 0
            );
            if (localScopedThreads.length > 0) {
              const migResp = await aiFetch('/api/copilot/threads/migrate-local', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  profileId: activeProfileId,
                  threads: localScopedThreads.map((t) => ({
                    clientLegacyId: t.id,
                    title: t.title,
                    rollingSummary: t.rollingSummary,
                    createdAt: t.createdAt,
                    updatedAt: t.updatedAt,
                    messages: t.messages.map((m) => ({
                      clientMessageId: m.id,
                      role: m.role,
                      content: m.text,
                      undoBatchId: m.undoBatchId || null,
                      createdAt: m.createdAt,
                    })),
                  })),
                }),
              });
              // ONLY mark migrated on 200 OK — never clear local fallback prematurely
              if (migResp.ok && !cancelled) {
                try {
                  window.localStorage.setItem(migrationFlagKey, '1');
                } catch {
                  // ignore storage quota
                }
              }
            } else {
              try {
                window.localStorage.setItem(migrationFlagKey, '1');
              } catch {
                // ignore
              }
            }
          }
        }

        // 2) Load lightweight cloud thread headers for this (userId, activeProfileId)
        const listResp = await aiFetch(
          `/api/copilot/threads?profileId=${encodeURIComponent(activeProfileId)}&limit=30`,
          { method: 'GET' }
        );
        if (!listResp.ok || cancelled) return;
        const listData = await listResp.json();
        if (!listData?.ok || !Array.isArray(listData.threads) || listData.threads.length === 0) return;

        const cloudThreads: Array<any> = listData.threads;
        const hydrateBox: { target: { cloudId: string; localId: string } | null } = { target: null };

        setThreads((prev) => {
          const byCloudOrLegacy = new Map<string, PersistedAgentThread>();
          for (const local of prev) {
            if (local.cloudThreadId) byCloudOrLegacy.set(local.cloudThreadId, local);
            byCloudOrLegacy.set(local.id, local);
          }

          const merged: PersistedAgentThread[] = [];
          const consumedLocalIds = new Set<string>();

          for (const ct of cloudThreads) {
            const existing =
              byCloudOrLegacy.get(ct.id) ||
              (ct.client_legacy_id ? byCloudOrLegacy.get(ct.client_legacy_id) : undefined);
            if (existing) {
              consumedLocalIds.add(existing.id);
              const nextItem: PersistedAgentThread = {
                ...existing,
                cloudThreadId: ct.id,
                title: ct.title || existing.title,
                rollingSummary: ct.rolling_summary || existing.rollingSummary,
                messageCount: typeof ct.message_count === 'number' ? ct.message_count : existing.messages.length,
                updatedAt: ct.updated_at || existing.updatedAt,
              };
              merged.push(nextItem);
              if (
                existing.id === threadId &&
                (existing.messages.length === 0 ||
                  (typeof ct.message_count === 'number' && ct.message_count > existing.messages.length))
              ) {
                hydrateBox.target = { cloudId: ct.id, localId: existing.id };
              }
            } else {
              const cloudEntry: PersistedAgentThread = {
                id: ct.id,
                cloudThreadId: ct.id,
                userId,
                title: ct.title || 'New Chat',
                autoTitled: ct.title && ct.title !== 'New Chat',
                contextScope: 'auto',
                rollingSummary: ct.rolling_summary || '',
                messageCount: typeof ct.message_count === 'number' ? ct.message_count : 0,
                messages: [],
                createdAt: ct.created_at || new Date().toISOString(),
                updatedAt: ct.updated_at || new Date().toISOString(),
              };
              merged.push(cloudEntry);
            }
          }

          for (const local of prev) {
            if (!consumedLocalIds.has(local.id)) {
              merged.push(local);
            }
          }

          // If current thread is an empty fresh placeholder and cloud has recent history, hydrate top cloud thread
          const activeLocal = prev.find((t) => t.id === threadId);
          if (
            !hydrateBox.target &&
            activeLocal &&
            activeLocal.messages.length === 0 &&
            cloudThreads[0]?.id &&
            (cloudThreads[0]?.message_count || 0) > 0
          ) {
            const topId = cloudThreads[0].id;
            const topEntry = merged.find((t) => t.cloudThreadId === topId || t.id === topId);
            if (topEntry && topEntry.messages.length === 0) {
              setThreadId(topEntry.id);
              hydrateBox.target = { cloudId: topId, localId: topEntry.id };
            }
          }

          saveAgentThreadsToStorage(userId, merged, threadId, activeProfileId);
          return merged;
        });

        if (hydrateBox.target && !cancelled) {
          await loadCloudMessagesForThread(hydrateBox.target.cloudId, hydrateBox.target.localId);
        }
      } catch {
        // Silently degrade to localStorage fallback
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, userId, activeProfileId, loadCloudMessagesForThread]);

  // Phase 3: Load Episodic Memories whenever the Memory panel opens
  useEffect(() => {
    if (!memoryOpen || !userId) return;
    let cancelled = false;
    setLoadingEpisodicMemories(true);
    void aiFetch(`/api/copilot/memories?profileId=${encodeURIComponent(activeProfileId)}`, {
      method: 'GET',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.ok && Array.isArray(data.memories)) {
          setEpisodicMemories(data.memories);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingEpisodicMemories(false);
      });
    return () => {
      cancelled = true;
    };
  }, [memoryOpen, userId, activeProfileId]);

  // Phase 3: Zero-Token Proactive Director Nudges (shared 5-minute client cache, invalidated via ecosystemBus)
  useEffect(() => {
    ensureProactiveNudgeBusSubscription();
    return subscribeProactiveNudgeUpdates(() => {
      setNudgeCacheVersion((v) => v + 1);
    });
  }, [userId, activeProfileId]);

  useEffect(() => {
    if (!isOpen || contextScope === 'discovery') return;
    const dismissed = getDismissedDirectorNudgeIds(userId, activeProfileId);
    const cached = getCachedProactiveNudges(userId, activeProfileId, uiLanguage);
    if (cached) {
      setProactiveNudges(filterVisibleDirectorNudges(cached, dismissed, 3));
      return;
    }
    let cancelled = false;
    const nicheParam =
      creatorProfile?.radarProfile?.nicheLabel ||
      creatorProfile?.aiContext?.nicheLabel ||
      creatorProfile?.niche ||
      '';
    void fetchProactiveDirectorNudges({
      userId,
      profileId: activeProfileId,
      niche: nicheParam,
      lang: uiLanguage,
    }).then((nudges) => {
      if (!cancelled) {
        setProactiveNudges(
          filterVisibleDirectorNudges(
            nudges,
            getDismissedDirectorNudgeIds(userId, activeProfileId),
            3
          )
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, userId, activeProfileId, contextScope, nudgeCacheVersion, creatorProfile, uiLanguage]);

  const handleServerUndoBatch = useCallback(
    async (msgId: string, batchId: string, force = false) => {
      if (!batchId || serverUndoingBatchId === batchId) return;
      setServerUndoingBatchId(batchId);
      setUndoErrorByMsgId((prev) => {
        if (!prev[msgId]) return prev;
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
      try {
        const resp = await aiFetch(`/api/copilot/undo/${encodeURIComponent(batchId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ force }),
        });
        const data = await resp.json().catch(() => ({ ok: false, error: 'Undo request failed.' }));
        if (!resp.ok || data?.ok === false) {
          setUndoErrorByMsgId((prev) => ({
            ...prev,
            [msgId]: data?.error || 'Could not undo changes. Please retry.',
          }));
          return;
        }
        const affectedDomains: EcosystemDomainEvent[] = Array.isArray(data.affectedDomains)
          ? data.affectedDomains
          : [];
        for (const domain of affectedDomains) {
          emitEcosystemEvent(domain, {
            source: 'agent_tool',
            profileId: activeProfileId,
          });
        }
        invalidateProactiveNudgeClientCache(userId, activeProfileId);
        const conflicts = Array.isArray(data.skippedConflicts) ? data.skippedConflicts : [];
        const conflictNotice =
          conflicts.length > 0
            ? tUi('board:copilotDrawer.undoConflictsSkipped', { count: conflicts.length })
            : undefined;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  undone: conflicts.length === 0 || Boolean(data.revertedCount > 0 || data.alreadyReverted),
                  ...(conflictNotice ? { undoConflictNotice: conflictNotice } : {}),
                }
              : m
          )
        );
      } catch (err) {
        setUndoErrorByMsgId((prev) => ({
          ...prev,
          [msgId]: err instanceof Error ? err.message : 'Undo failed. Please retry.',
        }));
      } finally {
        setServerUndoingBatchId((curr) => (curr === batchId ? null : curr));
      }
    },
    [serverUndoingBatchId, activeProfileId, userId]
  );

  const activeSkill = useMemo(
    () => customSkills.find((s) => s.id === activeSkillId) || null,
    [customSkills, activeSkillId]
  );

  const allSlashPrompts = useMemo(
    () => [...customPrompts, ...getLocalizedSlashPrompts()],
    [customPrompts, uiLanguage]
  );

  const linkedAssets = useLinkedAgentAssets();
  const [atTypeFilter, setAtTypeFilter] = useState<WorkspaceSearchTypeFilter>('all');
  const [atServerMatches, setAtServerMatches] = useState<WorkspaceSearchMatch[]>([]);
  const [isSearchingAt, setIsSearchingAt] = useState(false);
  const [atDismissedStartIdx, setAtDismissedStartIdx] = useState<number | null>(null);

  const isSlashTyping = draft.trimStart().startsWith('/');
  const slashQuery = isSlashTyping ? draft.trimStart().slice(1).toLowerCase() : '';
  const activeAtTrigger = useMemo(
    () => parseAtMentionTrigger(draft, caretPos),
    [draft, caretPos]
  );
  const showMentionPopup =
    Boolean(activeAtTrigger?.active) &&
    atDismissedStartIdx !== activeAtTrigger?.startIndex;
  const showSlashPopup = !showMentionPopup && (slashDrawerOpen || isSlashTyping);

  // Reset dismissal when user leaves the dismissed @ token
  useEffect(() => {
    if (!activeAtTrigger) {
      setAtDismissedStartIdx(null);
      setAtTypeFilter('all');
    } else if (
      atDismissedStartIdx !== null &&
      atDismissedStartIdx !== activeAtTrigger.startIndex
    ) {
      setAtDismissedStartIdx(null);
    }
  }, [activeAtTrigger, atDismissedStartIdx]);

  // Debounced (180ms) zero-cost read-only local Supabase search while @ popover is open
  useEffect(() => {
    if (!showMentionPopup || !activeAtTrigger) {
      setIsSearchingAt(false);
      return;
    }
    const controller = new AbortController();
    const queryStr = activeAtTrigger.query.trim();
    const timer = window.setTimeout(() => {
      setIsSearchingAt(true);
      const url = `/api/workspace/search?q=${encodeURIComponent(queryStr)}&type=${encodeURIComponent(
        atTypeFilter
      )}`;
      aiFetch(url, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : { matches: [] }))
        .then((data: { matches?: WorkspaceSearchMatch[] }) => {
          if (!controller.signal.aborted && Array.isArray(data.matches)) {
            setAtServerMatches(data.matches);
          }
        })
        .catch(() => {
          // Local workspace items still render immediately even if offline
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsSearchingAt(false);
          }
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [showMentionPopup, activeAtTrigger?.query, atTypeFilter]);

  const fallbackLocalAssetsFromCatalog = useMemo<WorkspaceSearchMatch[]>(
    () => mergeCleanBoardMentionAssets(localSearchAssets, workspaceMentionCatalog),
    [localSearchAssets, workspaceMentionCatalog]
  );

  const mergedAtMatches = useMemo(
    () =>
      mergeHybridWorkspaceSearchResults({
        serverMatches: atServerMatches,
        localMatches: fallbackLocalAssetsFromCatalog,
        query: activeAtTrigger?.query || '',
        typeFilter: atTypeFilter,
        limit: 8,
      }),
    [atServerMatches, fallbackLocalAssetsFromCatalog, activeAtTrigger?.query, atTypeFilter]
  );

  const handleSelectAtMatch = (match: WorkspaceSearchMatch) => {
    if (activeAtTrigger) {
      const { nextText, nextCursor } = stripAtMentionToken(
        draft,
        activeAtTrigger.startIndex,
        activeAtTrigger.endIndex
      );
      setDraft(nextText);
      setCaretPos(nextCursor);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(nextCursor, nextCursor);
      });
    }
    linkAssetToAgent(
      {
        id: match.id,
        type: match.type,
        title: match.title,
        subtitle: match.subtitle,
        shortcode: match.shortcode,
        thumbnail_url: match.thumbnail_url,
        payload: match.payload,
      },
      { silent: true }
    );
    setMentionHighlightIdx(0);
    setAtDismissedStartIdx(null);
  };

  const filteredSlashPrompts = useMemo(() => {
    if (!slashQuery) return allSlashPrompts;
    return allSlashPrompts.filter(
      (p) =>
        p.command.toLowerCase().includes(slashQuery) ||
        p.label.toLowerCase().includes(slashQuery) ||
        p.description.toLowerCase().includes(slashQuery)
    );
  }, [allSlashPrompts, slashQuery]);

  const activeFreshTab = useMemo(
    () => freshTabs.find((t) => t.id === activeTabId) || null,
    [freshTabs, activeTabId]
  );

  const isDiscoveryScopeActive = contextScope === 'discovery';

  const contextualSuggestions = useMemo(
    () =>
      buildAdaptiveCopilotSuggestions(
        activeViewLabel,
        isDiscoveryScopeActive ? null : selectedContext,
        isDiscoveryScopeActive ? 'Creator Studio' : activeBrand?.name || 'Creator Studio',
        isDiscoveryScopeActive ? null : creatorProfile,
        0,
        isDiscoveryScopeActive
      ),
    [activeViewLabel, selectedContext, activeBrand?.name, creatorProfile, isDiscoveryScopeActive, uiLanguage]
  );

  const suggestions = activeFreshTab ? activeFreshTab.cards : contextualSuggestions;

  const quickCommands = useMemo(
    () =>
      buildAdaptiveQuickCommands(
        activeViewLabel,
        isDiscoveryScopeActive ? null : selectedContext,
        isDiscoveryScopeActive ? 'Creator Studio' : activeBrand?.name || 'Creator Studio',
        isDiscoveryScopeActive
      ),
    [activeViewLabel, selectedContext, activeBrand?.name, isDiscoveryScopeActive, uiLanguage]
  );

  const greetingName = useMemo(() => {
    const fallbackCreator = tUi('board:copilotDrawer.creatorFallback');
    if (isDiscoveryScopeActive) return fallbackCreator;
    const handle = creatorProfile?.instagramHandle?.replace(/^@+/, '').trim();
    if (handle && handle.toLowerCase() !== 'yourhandle') return `@${handle}`;
    const brand = activeBrand?.name?.trim();
    if (brand && brand !== 'Creator Studio' && brand !== 'My Workspace') return brand;
    return fallbackCreator;
  }, [isDiscoveryScopeActive, creatorProfile?.instagramHandle, activeBrand?.name, tUi]);


  useEffect(() => {
    if (!isOpen) return;
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      (window.innerWidth < 768 ||
        (typeof window.matchMedia === 'function' &&
          window.matchMedia('(pointer: coarse)').matches));
    if (isCoarsePointer) return;
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [isOpen]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const { heightPx, overflowY } = computeAutoResizeHeight({
      scrollHeight: el.scrollHeight,
      minHeight: 34,
      maxHeight: 280,
    });
    el.style.height = `${heightPx}px`;
    el.style.overflowY = overflowY;
  }, [draft, isOpen]);

  const lastHandledModeReqRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isOpen || !pendingModeRequest) return;
    if (lastHandledModeReqRef.current === pendingModeRequest.id) return;
    lastHandledModeReqRef.current = pendingModeRequest.id;
    setQuickMode(pendingModeRequest.mode);
    if (pendingModeRequest.mode === 'hook-rewrite') {
      setFocusPreset('hook-specialist');
    } else if (pendingModeRequest.mode === 'strategy') {
      setFocusPreset('deep-strategist');
    } else {
      setFocusPreset('poppy-balanced');
    }
    if (pendingModeRequest.autoPrompt) {
      void handleSend(pendingModeRequest.autoPrompt, pendingModeRequest.mode);
    } else {
      if (pendingModeRequest.draftPrefill) {
        setDraft(pendingModeRequest.draftPrefill);
        setCaretPos(pendingModeRequest.draftPrefill.length);
      }
      setActiveTabId('chat');
    }
    onConsumePendingModeRequest?.();
  }, [isOpen, pendingModeRequest]);

  // Phase 3: 1-tap "Launch My Starter War Room" trigger from Onboarding or empty Strategy Board
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onLaunchStarter = (ev: Event) => {
      const detail = (ev as CustomEvent<{ niche?: string }>).detail;
      const nicheLabel = String(detail?.niche || '').trim();
      onOpen?.();
      setContextScope('workspace');
      setActiveTabId('chat');
      const prompt = nicheLabel
        ? `Launch my Starter Workspace for "${nicheLabel}": call niche_and_onboarding_engine with action="bootstrap_workspace" and niche="${nicheLabel}" to seed my Vault, Strategy Board, and Timeline.`
        : 'Launch my Starter Workspace: call niche_and_onboarding_engine with action="bootstrap_workspace" to seed my Vault, Strategy Board, and Timeline.';
      window.setTimeout(() => {
        void handleSend(prompt);
      }, 120);
    };
    window.addEventListener('youtumax:launch-starter-war-room', onLaunchStarter);
    return () => window.removeEventListener('youtumax:launch-starter-war-room', onLaunchStarter);
  }, [onOpen]);

  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 1024
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktopViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const mobileVisualViewport = useVisualViewport(isOpen && !isDesktopViewport && isSheetMode);

  const panelRef = useRef<HTMLElement | null>(null);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const closeDragRef = useRef<{
    startCoord: number;
    lastCoord: number;
    lastTime: number;
    velocity: number;
    panelSize: number;
  } | null>(null);
  const openSwipeRef = useRef<{
    startCoord: number;
    lastCoord: number;
    lastTime: number;
    velocity: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setDragOffsetPx(0);
      setIsDraggingSheet(false);
      closeDragRef.current = null;
    }
  }, [isOpen]);

  const handleCloseGrabPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const coord = isDesktopViewport ? e.clientX : e.clientY;
    const rect = panelRef.current?.getBoundingClientRect();
    const panelSize = isDesktopViewport
      ? rect?.width || 440
      : rect?.height || Math.round((typeof window !== 'undefined' ? window.innerHeight : 800) * 0.86);
    closeDragRef.current = {
      startCoord: coord,
      lastCoord: coord,
      lastTime: performance.now(),
      velocity: 0,
      panelSize,
    };
    setIsDraggingSheet(true);
    setDragOffsetPx(0);
  };

  const handleCloseGrabPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = closeDragRef.current;
    if (!st) return;
    const coord = isDesktopViewport ? e.clientX : e.clientY;
    const now = performance.now();
    const dt = Math.max(1, now - st.lastTime);
    st.velocity = (coord - st.lastCoord) / dt;
    st.lastCoord = coord;
    st.lastTime = now;
    const clamped = clampSwipeDragOffset(coord - st.startCoord, st.panelSize, true);
    setDragOffsetPx(clamped);
  };

  const handleCloseGrabPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = closeDragRef.current;
    if (!st) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    const decision = resolveSwipeDrawerSnap({
      deltaPx: dragOffsetPx,
      dimensionPx: st.panelSize,
      velocityPxPerMs: st.velocity,
      isOpen: true,
    });
    closeDragRef.current = null;
    setIsDraggingSheet(false);
    setDragOffsetPx(0);
    if (!decision.nextOpen) {
      onClose();
    }
  };

  const handleOpenHandlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const coord = isDesktopViewport ? e.clientX : e.clientY;
    openSwipeRef.current = {
      startCoord: coord,
      lastCoord: coord,
      lastTime: performance.now(),
      velocity: 0,
      moved: false,
    };
  };

  const handleOpenHandlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = openSwipeRef.current;
    if (!st) return;
    const coord = isDesktopViewport ? e.clientX : e.clientY;
    const now = performance.now();
    const dt = Math.max(1, now - st.lastTime);
    st.velocity = (coord - st.lastCoord) / dt;
    st.lastCoord = coord;
    st.lastTime = now;
    if (Math.abs(coord - st.startCoord) > 6) {
      st.moved = true;
    }
  };

  const handleOpenHandlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = openSwipeRef.current;
    if (!st) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const deltaPx = st.lastCoord - st.startCoord;
    const shouldOpen =
      !st.moved ||
      resolveSwipeDrawerSnap({
        deltaPx,
        dimensionPx: 140,
        velocityPxPerMs: st.velocity,
        isOpen: false,
      }).nextOpen;
    openSwipeRef.current = null;
    if (shouldOpen) {
      onOpen?.();
    }
  };

  const handleRefreshIdeasTab = () => {
    const nextTab = createFreshIdeaTabSnapshot({
      existingTabs: freshTabs,
      activeViewLabel,
      selectedContext: isDiscoveryScopeActive ? null : selectedContext,
      brandName: isDiscoveryScopeActive ? 'Creator Studio' : activeBrand?.name || 'Creator Studio',
      creatorProfile: isDiscoveryScopeActive ? null : creatorProfile,
      contextualCards: contextualSuggestions,
      isDiscoveryMode: isDiscoveryScopeActive,
    });
    setFreshTabs((prev) => [...prev, nextTab]);
    setActiveTabId(nextTab.id);
  };

  const handleCloseFreshTab = (tabId: string) => {
    setFreshTabs((prev) => prev.filter((t) => t.id !== tabId));
    if (activeTabId === tabId) {
      setActiveTabId('contextual');
    }
  };

  const handleAttachFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        setAttachmentImageDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleToggleVoiceCommand = () => {
    if (isListeningVoice) {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      setIsListeningVoice(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      const sampleTarget = selectedContext?.title || 'my latest script';
      setDraft(`For next Monday, move "${sampleTarget}" into next Monday and prep 3 hook variations`);
      inputRef.current?.focus();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = getIntlLocale(uiLanguage);
      rec.onresult = (ev) => {
        let transcript = '';
        for (let i = 0; i < ev.results.length; i++) {
          transcript += ev.results[i][0]?.transcript || '';
        }
        if (transcript.trim()) {
          setDraft(transcript.trim());
        }
      };
      rec.onerror = () => {
        setIsListeningVoice(false);
      };
      rec.onend = () => {
        setIsListeningVoice(false);
      };
      recognitionRef.current = rec;
      setIsListeningVoice(true);
      rec.start();
    } catch {
      setIsListeningVoice(false);
    }
  };

  const renderCardIcon = (key: CopilotSuggestionCard['iconKey']) => {
    const cls = 'w-4 h-4';
    switch (key) {
      case 'quote':
        return <Quote className={cls} />;
      case 'trend':
        return <TrendingUp className={cls} />;
      case 'users':
        return <Users className={cls} />;
      case 'film':
        return <Film className={cls} />;
      case 'layers':
        return <Layers className={cls} />;
      case 'calendar':
        return <Calendar className={cls} />;
      default:
        return <LayoutGrid className={cls} />;
    }
  };

  const renderContextIcon = (kind?: CopilotSelectedContext['kind']) => {
    const cls = 'w-3.5 h-3.5 shrink-0';
    switch (kind) {
      case 'video':
        return <Video className={cls} />;
      case 'carousel':
        return <Layers className={cls} />;
      case 'script':
        return <Film className={cls} />;
      case 'calendar-task':
        return <Calendar className={cls} />;
      default:
        return <LayoutGrid className={cls} />;
    }
  };

  const handleSaveVideoToVault = (vid: ReferenceVideoItem) => {
    if (!onSaveToVault) return;
    const item = convertReferenceVideoToVaultItem(vid, activeBrand?.id || 'brand-ottercrew');
    onSaveToVault(item);
    setSavedVaultIds((prev) => ({ ...prev, [vid.id]: true }));
  };

  const handleSaveReplyToVault = (msg: CopilotMessage) => {
    if (!onSaveToVault) return;
    const nowIso = new Date().toISOString();
    const title = msg.text.split('\n')[0].replace(/[*#]/g, '').trim().slice(0, 90) || 'YouTuMax AI Agent Insight';
    onSaveToVault({
      id: `vault-copilot-${Date.now()}`,
      brandId: activeBrand?.id || 'brand-ottercrew',
      kind: 'note',
      title,
      platform: 'instagram',
      content: msg.text,
      whyItWorks: `Saved from YouTuMax AI Agent (${activeSkill ? activeSkill.name : focusPreset})`,
      tags: ['copilot', ...(activeSkill ? [activeSkill.name.toLowerCase().slice(0, 20)] : [])],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setSavedVaultIds((prev) => ({ ...prev, [msg.id]: true }));
  };

  const handleStopGeneration = () => {
    try {
      abortControllerRef.current?.abort();
    } catch {
      // ignore
    }
    abortControllerRef.current = null;
    const streamMsgId = activeStreamMsgIdRef.current;
    activeStreamMsgIdRef.current = null;
    setIsSending(false);
    if (streamMsgId) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === streamMsgId
            ? {
                ...m,
                isStreaming: false,
                wasStopped: true,
                text: m.text && m.text.trim() ? m.text : 'Stopped by you.',
              }
            : m
        )
      );
    }
  };

  const handleSend = async (
    overridePrompt?: string,
    quickModeOverride?: CopilotQuickModeId,
    extraOptions?: {
      approvedBriefOverride?: ApprovedStrategyBrief | null;
      brainstormModeOverride?: boolean;
    }
  ) => {
    const rawPrompt = (overridePrompt ?? draft).trim();
    const promptText =
      rawPrompt ||
      (attachmentImageDataUrl ? 'Analyze this visual reference and suggest adaptation angles.' : '');
    if (!promptText || isSending) return;

    const doneIntent = detectDoneToScriptCommand(promptText);
    if (doneIntent.isDone && onCreateScriptFromCopilot) {
      const nowIsoDone = new Date().toISOString();
      const userDoneMsg: CopilotMessage = {
        id: `cu-${Date.now()}`,
        role: 'user',
        text: promptText,
        reasoningLevel,
        createdAt: nowIsoDone,
      };
      const pendingDoneId = `ca-done-${Date.now() + 1}`;
      const pendingDoneMsg: CopilotMessage = {
        id: pendingDoneId,
        role: 'assistant',
        text: '',
        reasoningLevel,
        steps: [
          {
            id: 'step-done-extract',
            stepIndex: 0,
            toolName: 'extract_ready_post',
            label: 'Analyzing...',
            status: 'running',
          },
        ],
        isStreaming: true,
        createdAt: nowIsoDone,
      };
      setMessages((prev) => [...prev, userDoneMsg, pendingDoneMsg]);
      setActiveTabId('chat');
      if (!overridePrompt) setDraft('');
      setAttachmentImageDataUrl(null);
      setIsSending(true);
      setErrorMsg(null);

      try {
        const resp = await aiFetch('/api/board/extract-ready-post', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            threadMessages: messages.map((m) => ({
              role: m.role,
              text: m.text,
              createdAt: m.createdAt,
            })),
            customNote: doneIntent.customNote,
            brandName: activeBrand?.name || 'Creator Studio',
            cameraGear: cameraGear || '',
            creatorMemory,
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          throw new Error(data.error || 'Could not extract final deliverable.');
        }
        const extracted = normalizeReadyProjectPayload(data);
        if (!extracted.hasValidDeliverable || extracted.items.length < 2) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingDoneId
                ? {
                    ...m,
                    isStreaming: false,
                    isErrorOrFallback: true,
                    text:
                      extracted.rejectionReason ||
                      'No finalized draft in this thread yet—tell me what to build or confirm your shot list/script first, then run /done.',
                  }
                : m
            )
          );
          return;
        }
        const fmtMeta = PRODUCTION_FORMAT_META[extracted.productionFormat];
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingDoneId
              ? {
                  ...m,
                  isStreaming: false,
                  text: `**Sent to Production Studio!**\n\nExtracted **${extracted.title}** (${fmtMeta.label} · ${extracted.items.length} ${fmtMeta.itemNoun}) from your thread without meta-chatter.`,
                }
              : m
          )
        );
        void Promise.resolve(
          onCreateScriptFromCopilot(
            extracted.title,
            buildReadyProjectDisplayText(extracted),
            {
              readyProject: extracted,
              productionFormat: extracted.productionFormat,
              cameraGear,
            }
          )
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Deliverable extraction failed.';
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingDoneId
              ? { ...m, isStreaming: false, isErrorOrFallback: true, text: msg }
              : m
          )
        );
      } finally {
        setIsSending(false);
      }
      return;
    }

    const effectiveQuickModeId = quickModeOverride ?? quickMode;
    const activeModeObj = getCopilotQuickMode(effectiveQuickModeId);
    const currentAttachment = attachmentImageDataUrl;
    setErrorMsg(null);
    setIsSending(true);
    const nowIso = new Date().toISOString();
    const userMessage: CopilotMessage = {
      id: `cu-${Date.now()}`,
      role: 'user',
      text: promptText,
      reasoningLevel,
      ...(currentAttachment ? { imageDataUrl: currentAttachment } : {}),
      createdAt: nowIso,
    };

    const streamAssistantId = `ca-${Date.now() + 1}`;
    activeStreamMsgIdRef.current = streamAssistantId;

    const initialSteps: CopilotAgentStepEvent[] = [];
    const resolvedTurnIntent = classifyCopilotIntent({
      message: promptText,
      scopeOverride: contextScope,
      hasMention: /@\[[^\]]+\]|(?:^|\s)@(?:script|blueprint|board|card|video|note|vault|hook|scene|shot|studio|radar|calendar|analytics|profile|voice)\b/i.test(
        promptText
      ),
      hasSelectedContextExplicit: false,
    });

    if (
      resolvedTurnIntent.mode === 'workspace' &&
      activeViewContext?.activeVisualBlueprint &&
      activeViewContext.activeVisualBlueprint.sceneCount > 0 &&
      /\b(blueprint|cuts?|scenes?|shots?|filming\s+mode|remix|match)\b/i.test(promptText)
    ) {
      initialSteps.push({
        id: 'step-0-local-blueprint',
        stepIndex: 0,
        toolName: 'active_view_context',
        label: 'Analyzing...',
        status: 'running',
      });
    } else if (
      resolvedTurnIntent.mode === 'workspace' &&
      activeViewContext?.activeScript &&
      activeViewContext.activeScript.beatCount > 0 &&
      /\b(this\s+script|open\s+script|beat|carousel|stories|polish|filming\s+mode|tighten)\b/i.test(
        promptText
      )
    ) {
      initialSteps.push({
        id: 'step-0-local-script',
        stepIndex: 0,
        toolName: 'active_view_context',
        label: 'Analyzing...',
        status: 'running',
      });
    }

    const placeholderAssistantMessage: CopilotMessage = {
      id: streamAssistantId,
      role: 'assistant',
      text: '',
      reasoningLevel,
      steps: initialSteps,
      isStreaming: true,
      createdAt: new Date().toISOString(),
    };

    const historyForRequest = messages
      .filter((m) => !m.wasStopped && m.text.trim())
      .slice(rollingSummary.trim() ? -12 : -20)
      .map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        text: m.text,
      }));

    setMessages((prev) => [...prev, userMessage, placeholderAssistantMessage]);
    setActiveTabId('chat');
    if (!overridePrompt) setDraft('');
    setAttachmentImageDataUrl(null);

    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    });

    const mentionedCtx = resolveMentionedWorkspaceContext(promptText, workspaceMentionCatalog);
    const selectedBlueprintFallback =
      selectedContext?.kind === 'visual-blueprint' &&
      !mentionedCtx.matchedItems.some((m) => m.id === `board-node:${selectedContext.id}`)
        ? workspaceMentionCatalog.find(
            (m) =>
              m.id === `board-node:${selectedContext.id}` ||
              (m.subType === 'visual-blueprint' &&
                m.label.toLowerCase() === selectedContext.title.toLowerCase())
          )?.contextText || ''
        : '';
    const enrichedWorkspaceSummary = [
      activeModeObj ? `=== ACTIVE AGENT MODE ===\n${activeModeObj.systemGuidance}` : '',
      mentionedCtx.contextBlock,
      selectedBlueprintFallback ? `### SELECTED VISUAL BLUEPRINT CONTEXT\n${selectedBlueprintFallback}` : '',
      activeProjectContext?.fullContextBlock || '',
      workspaceSummary,
    ]
      .filter(Boolean)
      .join('\n\n');

    const effectiveSelectedContext =
      selectedContext ||
      (activeProjectContext
        ? {
            kind:
              activeProjectContext.kind === 'script'
                ? 'script'
                : activeProjectContext.kind === 'carousel'
                  ? 'carousel'
                  : 'node',
            id: activeProjectContext.id,
            title: activeProjectContext.title,
            summary: activeProjectContext.summaryLine,
          }
        : undefined);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const finalizeWithPayload = (data: {
      reply?: string;
      steps?: CopilotAgentStepEvent[];
      mutations?: CopilotStructuredMutation[];
      pendingConfirmations?: CopilotPendingConfirmation[];
      proposedPreferences?: BrainPreferenceProposal[];
      committedPreferences?: BrainPreferenceProposal[];
      updatedPreferences?: UpdatedBrainPreferencesPayload;
      nextMoveChips?: NextMoveActionChip[];
      retrySearchChips?: VideoSearchRetryChip[];
      isErrorOrFallback?: boolean;
      videoSearchZeroResults?: boolean;
      rollingSummary?: string;
      updatedCreatorMemory?: CreatorMemoryStore;
      discoveredVideos?: ReferenceVideoItem[];
      citations?: WebCitation[];
      actions?: CopilotWorkspaceAction[];
      actions_executed?: AgentActionReceiptItem[];
      brainstormBrief?: BrainstormBriefCardData;
      structuredScript?: TypedAgentScriptPayload;
      reasoningIntent?: string;
      suppressActionCards?: boolean;
      undoBatchId?: string;
      undoActionCount?: number;
      chainSteps?: CopilotChainStep[];
      followUpChips?: CopilotFollowUpChip[];
      cloudThreadId?: string;
      threadTitle?: string;
    }) => {
      if (typeof data.rollingSummary === 'string') {
        setRollingSummary(data.rollingSummary);
      }

      const hasCommittedPreferences =
        Array.isArray(data.committedPreferences) && data.committedPreferences.length > 0;
      const hasPendingProposedPreferences =
        Array.isArray(data.proposedPreferences) && data.proposedPreferences.length > 0;

      if (
        data.updatedPreferences &&
        onApplyBrainPreferencesUpdate &&
        (hasCommittedPreferences || !hasPendingProposedPreferences)
      ) {
        try {
          onApplyBrainPreferencesUpdate(activeProfileId, data.updatedPreferences);
        } catch (cbErr) {
          console.warn('[copilot] onApplyBrainPreferencesUpdate failed:', cbErr);
        }
      }

      // Gate Creator Memory persistence strictly behind explicit Save-to-Brain / committedPreferences
      // so proposing a preference NEVER fires a silent pre-confirm PUT /api/studio-sync/profile.
      if (
        data.updatedCreatorMemory &&
        hasCommittedPreferences &&
        onUpdateCreatorMemory
      ) {
        try {
          onUpdateCreatorMemory(sanitizeCreatorMemoryStore(data.updatedCreatorMemory));
        } catch (cbErr) {
          console.warn('[copilot] onUpdateCreatorMemory failed:', cbErr);
        }
      }

      if (Array.isArray(data.actions) && data.actions.length > 0 && onExecuteWorkspaceActions) {
        try {
          onExecuteWorkspaceActions(data.actions);
        } catch (cbErr) {
          console.warn('[copilot] onExecuteWorkspaceActions failed:', cbErr);
        }
      }

      let undoInfo: { undoSnapshotId?: string; undoLabel?: string } | void = undefined;
      if (
        Array.isArray(data.mutations) &&
        data.mutations.length > 0 &&
        onApplyAgentMutations
      ) {
        try {
          undoInfo = onApplyAgentMutations(data.mutations);
        } catch (cbErr) {
          console.warn('[copilot] onApplyAgentMutations failed:', cbErr);
        }
      }

      if (Array.isArray(data.actions_executed) && data.actions_executed.length > 0) {
        try {
          emitActionsExecutedEvents(data.actions_executed);
        } catch (cbErr) {
          console.warn('[copilot] emitActionsExecutedEvents failed:', cbErr);
        }
      }

      const cleanReply = typeof data.reply === 'string' ? data.reply.trim() : '';
      const replyMissingOrFallback = Boolean(data.isErrorOrFallback || !cleanReply);
      const safeFinalText =
        cleanReply ||
        'Could not complete the response cleanly on this pass. Please try rephrasing or narrowing your prompt.';

      const committedViaText =
        Array.isArray(data.committedPreferences) && data.committedPreferences.length > 0;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === streamAssistantId) {
            return {
              ...m,
              text: safeFinalText,
              isStreaming: false,
              ...(replyMissingOrFallback ? { isErrorOrFallback: true } : {}),
              ...(data.videoSearchZeroResults ? { videoSearchZeroResults: true } : {}),
              steps: Array.isArray(data.steps) ? data.steps : m.steps,
              ...(Array.isArray(data.chainSteps) && data.chainSteps.length > 0
                ? { chainSteps: data.chainSteps }
                : {}),
              ...(Array.isArray(data.followUpChips) && data.followUpChips.length > 0
                ? { followUpChips: data.followUpChips }
                : {}),
              ...(Array.isArray(data.mutations) && data.mutations.length > 0
                ? { mutations: data.mutations }
                : {}),
              ...(Array.isArray(data.pendingConfirmations) &&
              data.pendingConfirmations.length > 0
                ? { pendingConfirmations: data.pendingConfirmations }
                : {}),
              ...(Array.isArray(data.proposedPreferences) && data.proposedPreferences.length > 0
                ? {
                    proposedPreferences: data.proposedPreferences,
                    preferenceCardState: 'pending' as BrainPreferenceCardState,
                  }
                : {}),
              ...(committedViaText
                ? {
                    committedPreferences: data.committedPreferences,
                    preferenceCardState: 'saved' as BrainPreferenceCardState,
                  }
                : {}),
              ...(Array.isArray(data.nextMoveChips) && data.nextMoveChips.length > 0
                ? { nextMoveChips: data.nextMoveChips }
                : {}),
              ...(Array.isArray(data.retrySearchChips) && data.retrySearchChips.length > 0
                ? { retrySearchChips: data.retrySearchChips }
                : {}),
              ...(undoInfo?.undoSnapshotId
                ? {
                    undoSnapshotId: undoInfo.undoSnapshotId,
                    undoLabel: undoInfo.undoLabel || 'Undo AI Edit',
                  }
                : {}),
              ...(typeof data.undoBatchId === 'string' && data.undoBatchId
                ? {
                    undoBatchId: data.undoBatchId,
                    undoActionCount:
                      typeof data.undoActionCount === 'number' && data.undoActionCount > 0
                        ? data.undoActionCount
                        : 1,
                  }
                : {}),
              ...(Array.isArray(data.discoveredVideos) && data.discoveredVideos.length > 0
                ? { discoveredVideos: data.discoveredVideos }
                : {}),
              ...(Array.isArray(data.citations) && data.citations.length > 0
                ? { citations: data.citations }
                : {}),
              ...(Array.isArray(data.actions) && data.actions.length > 0
                ? { executedActions: data.actions }
                : {}),
              ...(Array.isArray(data.actions_executed) && data.actions_executed.length > 0
                ? { actionsExecuted: data.actions_executed }
                : {}),
              ...(data.brainstormBrief ? { brainstormBrief: data.brainstormBrief } : {}),
              ...(data.structuredScript ? { structuredScript: data.structuredScript } : {}),
              ...(data.reasoningIntent ? { reasoningIntent: data.reasoningIntent } : {}),
              ...(data.suppressActionCards ? { suppressActionCards: true } : {}),
            };
          }
          // If the user just confirmed pending proposals via text ("Yes, save it"), resolve the prior pending card
          if (
            committedViaText &&
            m.role === 'assistant' &&
            Array.isArray(m.proposedPreferences) &&
            m.proposedPreferences.length > 0 &&
            (!m.preferenceCardState || m.preferenceCardState === 'pending')
          ) {
            return {
              ...m,
              preferenceCardState: 'saved' as BrainPreferenceCardState,
              committedPreferences: data.committedPreferences,
            };
          }
          return m;
        })
      );

      // Sync cloudThreadId returned by server so reloads & cross-device sync link seamlessly
      if (typeof data.cloudThreadId === 'string' && data.cloudThreadId) {
        const returnedCloudId = data.cloudThreadId;
        const returnedTitle = typeof data.threadTitle === 'string' ? data.threadTitle.trim() : '';
        setThreads((prev) => {
          const updated = prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  cloudThreadId: returnedCloudId,
                  ...(returnedTitle && t.title === 'New Chat' ? { title: returnedTitle } : {}),
                }
              : t
          );
          saveAgentThreadsToStorage(userId, updated, threadId, activeProfileId);
          return updated;
        });
      }

      // Silently generate a concise 3-5 word thread title once per thread on first assistant reply
      const currentThreadObj = threads.find((t) => t.id === threadId);
      if (currentThreadObj && !currentThreadObj.autoTitled && data.reply?.trim()) {
        const targetThreadId = threadId;
        void aiFetch('/api/copilot/threads/title', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userPrompt: promptText,
            assistantReply: data.reply,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((titled) => {
            if (titled && typeof titled.title === 'string' && titled.title.trim()) {
              setThreads((prev) => {
                const updated = prev.map((t) =>
                  t.id === targetThreadId
                    ? { ...t, title: titled.title.trim(), autoTitled: true }
                    : t
                );
                saveAgentThreadsToStorage(userId, updated, threadId, activeProfileId);
                return updated;
              });
            }
          })
          .catch(() => {
            // Keep deterministic fallback title silently
          });
      }

      // Immediately unlock composer once final payload is committed so trailing keep-alive chunks never lock the UI
      if (abortControllerRef.current === abortController) {
        abortControllerRef.current = null;
      }
      if (activeStreamMsgIdRef.current === streamAssistantId) {
        activeStreamMsgIdRef.current = null;
      }
      setIsSending(false);

      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
      });
    };

    try {
      const resp = await aiFetch('/api/copilot/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson, application/json',
        },
        signal: abortController.signal,
        body: JSON.stringify({
          stream: true,
          message: promptText,
          contextScope,
          boardContextScope: effectiveBoardScope,
          advancedMode: Boolean(advancedMode),
          profileId: activeProfileId || getLiveWorkspaceState().activeProfileId || 'default',
          selectedBoardCards: effectiveBoardScope === 'selected' ? selectedBoardCards.slice(0, 6) : [],
          // Brain V2: never ship full allBoardCards dump or 16 KB workspaceSummary on every turn —
          // server reads live Supabase tables via the 16 Four-Hands tools and cached CreatorBrainContext.
          allBoardCards: [],
          linkedAssets: linkedAssets.map((a) => ({
            id: a.id,
            type: a.type,
            title: a.title,
            ...(a.subtitle ? { subtitle: a.subtitle } : {}),
            ...(a.shortcode ? { shortcode: a.shortcode } : {}),
            ...(a.payload ? { payload: a.payload } : {}),
          })),
          liveWorkspaceState: getLiveWorkspaceState(),
          brainstormMode:
            extraOptions?.brainstormModeOverride !== undefined
              ? extraOptions.brainstormModeOverride
              : brainstormMode,
          approvedBrief:
            extraOptions?.approvedBriefOverride !== undefined
              ? extraOptions.approvedBriefOverride
              : approvedBrief,
          brandDnaProfile: creatorProfile?.brandIdentity || undefined,
          history: historyForRequest,
          rollingSummary,
          threadId: threads.find((t) => t.id === threadId)?.cloudThreadId || threadId,
          reasoningLevel,
          focusPreset,
          quickMode: effectiveQuickModeId,
          brandName:
            creatorProfile?.brandIdentity?.brandName || activeBrand?.name || 'Creator Studio',
          brandId: activeBrand?.id,
          brandVoice: [
            activeBrand?.voiceSummary || '',
            activeBrand?.speakingStyle || '',
            formatBrandDnaSystemBlock(creatorProfile, activeBrand),
            `(Focus: ${activeModeObj ? activeModeObj.label : focusPreset})`,
          ]
            .filter(Boolean)
            .join(' ')
            .trim(),
          cameraGear: resolvedTurnIntent.mode === 'workspace' ? cameraGear || '' : '',
          activeView: activeViewLabel,
          activeViewSubTab: activeViewKey || undefined,
          activeViewContext:
            resolvedTurnIntent.mode === 'workspace' || activeProjectContext?.kind === 'script'
              ? activeViewContext || undefined
              : undefined,
          ...(activeProjectContext?.kind === 'script'
            ? {
                activeScriptId: activeProjectContext.id,
                activeScriptTitle: activeProjectContext.title,
                activeScriptContext: activeProjectContext.fullContextBlock.slice(0, 3200),
              }
            : {}),
          selectedContext:
            (effectiveBoardScope === 'selected' && resolvedTurnIntent.mode === 'workspace') ||
            activeProjectContext?.kind === 'script'
              ? effectiveSelectedContext
              : undefined,
          recentActions:
            resolvedTurnIntent.mode === 'workspace' ? recentActions.slice(-8) : [],
          workspaceSummary:
            activeProjectContext?.kind === 'script'
              ? enrichedWorkspaceSummary.slice(0, 3400)
              : mentionedCtx.contextBlock || selectedBlueprintFallback
                ? enrichedWorkspaceSummary.slice(0, 3400)
                : '',
          canonicalWorkspaceSnapshot:
            resolvedTurnIntent.mode === 'workspace'
              ? canonicalWorkspaceSnapshot || undefined
              : undefined,
          workspaceSnapshotData:
            resolvedTurnIntent.mode === 'workspace'
              ? workspaceSnapshotData || undefined
              : undefined,
          activePersonalization: activePersonalization || undefined,
          creatorProfile: creatorProfile || undefined,
          creatorMemory:
            resolvedTurnIntent.mode === 'workspace' ? creatorMemory || undefined : undefined,
          ...((): { pendingPreferenceProposals?: BrainPreferenceProposal[] } => {
            const latestPending = [...messages]
              .reverse()
              .find(
                (m) =>
                  m.role === 'assistant' &&
                  Array.isArray(m.proposedPreferences) &&
                  m.proposedPreferences.length > 0 &&
                  (!m.preferenceCardState || m.preferenceCardState === 'pending')
              );
            return latestPending?.proposedPreferences?.length
              ? { pendingPreferenceProposals: latestPending.proposedPreferences }
              : {};
          })(),
          ...(creatorNervousSystemPrompt ? { creatorNervousSystemPrompt } : {}),
          ...(referenceFormatFidelityPrompt && resolvedTurnIntent.mode === 'workspace'
            ? { referenceFormatFidelityPrompt }
            : {}),
          ...(activeSkill && resolvedTurnIntent.mode === 'workspace' ? { activeSkill } : {}),
          ...(currentAttachment ? { attachmentImageDataUrl: currentAttachment } : {}),
        }),
      });

      const contentType = String(resp.headers.get('content-type') || '');
      if (contentType.includes('application/x-ndjson') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let receivedFinal = false;

        const readChunkWithTimeout = async () => {
          let timerId: ReturnType<typeof setTimeout> | null = null;
          try {
            return await Promise.race([
              reader.read(),
              new Promise<never>((_, reject) => {
                timerId = setTimeout(
                  () => reject(new Error('AI Agent response timed out while streaming.')),
                  90_000
                );
              }),
            ]);
          } finally {
            if (timerId !== null) clearTimeout(timerId);
          }
        };

        try {
          streamLoop: while (true) {
            const { value, done } = await readChunkWithTimeout();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line) continue;
              let eventObj: any;
              try {
                eventObj = JSON.parse(line);
              } catch {
                continue;
              }
              if (eventObj?.type === 'step' && eventObj.step) {
                const incomingStep = eventObj.step as CopilotAgentStepEvent;
                setMessages((prev) =>
                  prev.map((m) => {
                    if (m.id !== streamAssistantId) return m;
                    const existing = (m.steps || []).filter(
                      (s) => s.id !== 'step-0-local-blueprint' && s.id !== 'step-0-local-script'
                    );
                    const idx = existing.findIndex((s) => s.id === incomingStep.id);
                    const nextSteps =
                      idx >= 0
                        ? existing.map((s, i) => (i === idx ? incomingStep : s))
                        : [...existing, incomingStep];
                    return {
                      ...m,
                      steps: nextSteps,
                    };
                  })
                );
                requestAnimationFrame(() => {
                  scrollRef.current?.scrollTo({
                    top: scrollRef.current.scrollHeight,
                    behavior: 'smooth',
                  });
                });
              } else if (eventObj?.type === 'chain_step' && typeof eventObj.stepIndex === 'number') {
                const incomingChainStep: CopilotChainStep = {
                  ...(eventObj.batchId ? { batchId: String(eventObj.batchId) } : {}),
                  stepIndex: Number(eventObj.stepIndex),
                  totalSteps: Math.max(1, Number(eventObj.totalSteps) || 1),
                  label: String(eventObj.label || 'Running production step...'),
                  status:
                    eventObj.status === 'failed'
                      ? 'failed'
                      : eventObj.status === 'done'
                        ? 'done'
                        : 'running',
                  ...(eventObj.toolName ? { toolName: String(eventObj.toolName) } : {}),
                  ...(eventObj.error ? { error: String(eventObj.error) } : {}),
                  ...(eventObj.entity ? { entity: eventObj.entity } : {}),
                };
                setMessages((prev) =>
                  prev.map((m) => {
                    if (m.id !== streamAssistantId) return m;
                    const existing = m.chainSteps || [];
                    const idx = existing.findIndex(
                      (s) => s.stepIndex === incomingChainStep.stepIndex
                    );
                    const nextChain =
                      idx >= 0
                        ? existing.map((s, i) => (i === idx ? incomingChainStep : s))
                        : [...existing, incomingChainStep].sort(
                            (a, b) => a.stepIndex - b.stepIndex
                          );
                    return {
                      ...m,
                      chainSteps: nextChain,
                    };
                  })
                );
              } else if (eventObj?.type === 'follow_ups' && Array.isArray(eventObj.chips)) {
                const chips = (eventObj.chips as CopilotFollowUpChip[]).filter(
                  (c) => c && typeof c.label === 'string' && typeof c.prompt === 'string'
                );
                if (chips.length > 0) {
                  setMessages((prev) =>
                    prev.map((m) => (m.id === streamAssistantId ? { ...m, followUpChips: chips } : m))
                  );
                }
              } else if (eventObj?.type === 'delta' && typeof eventObj.text === 'string' && eventObj.text) {
                const deltaChunk = eventObj.text as string;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === streamAssistantId
                      ? {
                          ...m,
                          text: `${m.text || ''}${deltaChunk}`,
                          isStreaming: true,
                        }
                      : m
                  )
                );
                requestAnimationFrame(() => {
                  scrollRef.current?.scrollTo({
                    top: scrollRef.current.scrollHeight,
                    behavior: 'auto',
                  });
                });
              } else if (eventObj?.type === 'event' && eventObj.event?.event) {
                emitEcosystemEvent(eventObj.event.event, eventObj.event);
              } else if (eventObj?.type === 'ui_command' && eventObj.command?.command) {
                dispatchAgentUiCommand(eventObj.command);
              } else if (eventObj?.type === 'final' && eventObj.payload) {
                receivedFinal = true;
                finalizeWithPayload(eventObj.payload);
                void reader.cancel().catch(() => {});
                break streamLoop;
              } else if (eventObj?.type === 'error') {
                throw new Error(eventObj.error || 'YouTuMax AI Agent request failed.');
              }
            }
          }

          if (!receivedFinal && buffer.trim()) {
            try {
              const trailing = JSON.parse(buffer.trim());
              if (trailing?.type === 'final' && trailing.payload) {
                receivedFinal = true;
                finalizeWithPayload(trailing.payload);
              } else if (trailing?.reply) {
                receivedFinal = true;
                finalizeWithPayload(trailing);
              }
            } catch {
              // ignore trailing fragment
            }
          }

          if (!receivedFinal) {
            finalizeWithPayload({
              reply: 'Completed without a final reply payload. Please try again.',
              isErrorOrFallback: true,
            });
          }
        } finally {
          void reader.cancel().catch(() => {});
        }
      } else {
        const data = (await resp.json()) as {
          reply?: string;
          steps?: CopilotAgentStepEvent[];
          mutations?: CopilotStructuredMutation[];
          pendingConfirmations?: CopilotPendingConfirmation[];
          proposedPreferences?: BrainPreferenceProposal[];
          committedPreferences?: BrainPreferenceProposal[];
          updatedPreferences?: UpdatedBrainPreferencesPayload;
          nextMoveChips?: NextMoveActionChip[];
          rollingSummary?: string;
          discoveredVideos?: ReferenceVideoItem[];
          citations?: WebCitation[];
          actions?: CopilotWorkspaceAction[];
          actions_executed?: AgentActionReceiptItem[];
          error?: string;
        };

        if (!resp.ok) {
          throw new Error(data.error || 'YouTuMax AI Agent request failed.');
        }

        finalizeWithPayload(data);
      }
    } catch (err) {
      const isAbort =
        abortController.signal.aborted ||
        (err instanceof Error &&
          (err.name === 'AbortError' || /aborted|stopped/i.test(err.message)));
      if (isAbort) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === streamAssistantId
              ? {
                  ...m,
                  isStreaming: false,
                  wasStopped: true,
                  text: m.text && m.text.trim() ? m.text : 'Stopped by you.',
                }
              : m
          )
        );
      } else {
        const errText = err instanceof Error ? err.message : 'Unable to reach AI Agent.';
        setErrorMsg(errText);
        setMessages((prev) => prev.filter((m) => m.id !== streamAssistantId));
      }
    } finally {
      if (abortControllerRef.current === abortController) {
        abortControllerRef.current = null;
      }
      if (activeStreamMsgIdRef.current === streamAssistantId) {
        activeStreamMsgIdRef.current = null;
      }
      setIsSending(false);
    }
  };

  const memoryRuleCount = countCreatorMemoryRules(creatorMemory);
  const localizedFocusLabel = (id: ChatFocusPreset, fallback: string) => {
    const key = `board:focusOptions.${id}`;
    const val = tUi(key);
    return val && val !== key ? val : fallback;
  };
  const activeFocusLabel = (() => {
    const opt = FOCUS_OPTIONS.find((item) => item.id === focusPreset);
    return opt ? localizedFocusLabel(opt.id, opt.label) : localizedFocusLabel('poppy-balanced', 'Agent Balanced');
  })();
  const localizedQuickModes = useMemo(() => getLocalizedCopilotQuickModes(tUi), [tUi]);
  const activeQuickModeMeta =
    quickMode !== 'general' ? localizedQuickModes.find((m) => m.id === quickMode) || null : null;
  const hasSettingsCustomization =
    Boolean(activeSkill) || focusPreset !== 'poppy-balanced' || memoryRuleCount > 0;
  const selectedContextIsAlreadyLinked = Boolean(
    selectedContext &&
      linkedAssets.some(
        (asset) => asset.title.trim().toLowerCase() === selectedContext.title.trim().toLowerCase()
      )
  );
  const pinnedHeadline = selectedContext
    ? selectedContext.title
    : linkedAssets[0]?.title || null;
  const hasActiveOpenScriptDoc = Boolean(
    activeProjectContext?.kind === 'script' && activeProjectContext.id
  );
  const hasAnyAttachedContext =
    linkedAssets.length > 0 ||
    hasActiveOpenScriptDoc ||
    Boolean(selectedContext && !selectedContextIsAlreadyLinked) ||
    Boolean(attachmentImageDataUrl) ||
    Boolean(approvedBrief) ||
    effectiveBoardScope !== 'chat_only' ||
    brainstormMode ||
    Boolean(activeQuickModeMeta);

  const starterPills = useMemo(() => {
    const targetRef = pinnedHeadline ? `"${pinnedHeadline.slice(0, 60)}"` : '';
    return [
      {
        id: 'hook-rewrite' as CopilotQuickModeId,
        label: tUi('workspace:copilotStarter.hookRewrite'),
        prompt: targetRef
          ? tUi('workspace:copilotStarter.hookRewritePromptPinned', { target: targetRef })
          : tUi('workspace:copilotStarter.hookRewritePromptGeneric'),
      },
      {
        id: 'director-audit' as CopilotQuickModeId,
        label: tUi('workspace:copilotStarter.directorAudit'),
        prompt: targetRef
          ? tUi('workspace:copilotStarter.directorAuditPromptPinned', { target: targetRef })
          : activeProjectContext?.hasPopulatedScript
            ? tUi('workspace:copilotStarter.directorAuditPromptOpenScript')
            : tUi('workspace:copilotStarter.directorAuditPromptGeneric'),
      },
      {
        id: 'recording-recipe' as CopilotQuickModeId,
        label: tUi('workspace:copilotStarter.recordingRecipe'),
        prompt: targetRef
          ? tUi('workspace:copilotStarter.recordingRecipePromptPinned', { target: targetRef })
          : tUi('workspace:copilotStarter.recordingRecipePromptGeneric'),
      },
      {
        id: 'strategy' as CopilotQuickModeId,
        label: tUi('workspace:copilotStarter.strategy'),
        prompt: targetRef
          ? tUi('workspace:copilotStarter.strategyPromptPinned', { target: targetRef })
          : tUi('workspace:copilotStarter.strategyPromptGeneric'),
      },
    ];
  }, [pinnedHeadline, activeProjectContext?.hasPopulatedScript, tUi, uiLanguage]);

  const effectiveSlashTab: 'actions' | 'ideas' | 'prompts' = isSlashTyping
    ? 'prompts'
    : slashPopoverTab;

  const agentInnerContent = (
    <>
      <input
        ref={attachInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleAttachFile}
      />

      {/* ZONE 1 — Slim Header (1 clean row, Dynamic Island safe in sheet mode) */}
      <div
        className="relative px-4 pb-3 border-b border-white/[0.08] bg-[#08090a] flex items-center justify-between gap-2 shrink-0 min-w-0"
        style={{
          paddingTop: isSheetMode
            ? isDesktopViewport
              ? 'max(12px, env(safe-area-inset-top, 0px))'
              : 'max(12px, env(safe-area-inset-top, 0px))'
            : '12px',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-7 h-7 rounded-lg border border-white/[0.09] bg-[#191a1f] flex items-center justify-center shrink-0 text-[#c4b5fd]">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                data-testid="youtumax-copilot-title"
                className="text-sm font-semibold tracking-tight text-[#f7f8f8] truncate"
              >{tUi('board:copilotDrawer.aiAgent')}{' '}</span>
              {activeSkill && (
                <span className="px-1.5 py-0.5 rounded bg-[#7c3aed]/15 border border-[#7c3aed]/35 text-[10px] font-medium text-[#c4b5fd] truncate max-w-[110px]">
                  {activeSkill.name}
                </span>
              )}
            </div>
            <div className="text-[11px] text-[#8a8f98] truncate">
              {isDiscoveryScopeActive
                ? tUi('board:auto.discoveryUnbiasedResearch')
                : [
                    creatorProfile?.aiContext?.nicheLabel ||
                      creatorProfile?.brandIdentity?.brandName ||
                      activeBrand?.name ||
                      'Creator Studio',
                    activeQuickModeMeta ? activeQuickModeMeta.shortLabel : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0" ref={settingsPopoverRef}>
          <button
            type="button"
            data-testid="agent-new-chat-btn"
            title={tUi('board:copilotDrawer.newChat')}
            aria-label={tUi('board:copilotDrawer.newAiAgentChat')}
            onClick={() => {
              const fresh = createNewAgentThread({ userId, contextScope: 'auto' });
              setThreads((prev) => {
                const next = [fresh, ...prev];
                saveAgentThreadsToStorage(userId, next, fresh.id, activeProfileId);
                return next;
              });
              setThreadId(fresh.id);
              setMessages([]);
              setRollingSummary('');
              setContextScope('auto');
              setErrorMsg(null);
              setActiveTabId('chat');
              setHistoryOpen(false);
              setMemoryOpen(false);
              setSettingsPopoverOpen(false);
            }}
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border border-white/[0.08] bg-[#13181E] text-zinc-200 hover:text-white hover:border-white/[0.20] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#8b5cf6]" />
          </button>

          <button
            type="button"
            data-testid="agent-history-btn"
            title={tUi('board:copilotDrawer.chatHistory')}
            aria-label={tUi('board:copilotDrawer.openChatHistory')}
            aria-expanded={historyOpen}
            onClick={() => {
              setHistoryOpen((v) => !v);
              setMemoryOpen(false);
              setSettingsPopoverOpen(false);
            }}
            className={`min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              historyOpen
                ? 'border-[#8b5cf6]/60 bg-[#8b5cf6]/12 text-[#8b5cf6]'
                : 'border-white/[0.08] bg-[#13181E] text-zinc-300 hover:text-white hover:border-white/[0.18]'
            }`}
          >
            <History className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="agent-settings-popover-btn"
            title={tUi('board:copilotDrawer.agentSettingsSkillsMemory')}
            aria-label={tUi('board:copilotDrawer.openAiAgentSettingsAndTools')}
            aria-expanded={settingsPopoverOpen}
            onClick={() => {
              setSettingsPopoverOpen((v) => !v);
              setContextPopoverOpen(false);
              setSlashDrawerOpen(false);
            }}
            className={`relative min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              settingsPopoverOpen || memoryOpen
                ? 'border-[#8b5cf6]/60 bg-[#8b5cf6]/12 text-[#8b5cf6]'
                : 'border-white/[0.08] bg-[#13181E] text-zinc-300 hover:text-white hover:border-white/[0.18]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            {hasSettingsCustomization && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#8b5cf6]"
              />
            )}
          </button>

          {isSheetMode && (
            <button
              type="button"
              data-testid="agent-close-sheet-btn"
              aria-label={tUi('board:copilotDrawer.closeAiAgent')}
              onClick={onClose}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {/* Settings / Tools Popover (clamped safely inside mobile viewport) */}
          {settingsPopoverOpen && (
            <div
              data-testid="agent-settings-popover"
              role="dialog"
              aria-label={tUi('board:copilotDrawer.aiAgentSettingsAndTools')}
              className={`absolute right-3 top-full mt-1.5 w-[min(320px,calc(100vw-24px))] max-h-[70dvh] overflow-y-auto rounded-xl border border-white/[0.12] bg-[#13181E] shadow-[0_20px_50px_rgba(0,0,0,0.75)] p-3 space-y-3 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.07]">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">{tUi('board:copilotDrawer.agentSettings')}{' '}</span>
                <button
                  type="button"
                  aria-label={tUi('board:copilotDrawer.closeSettingsPopover')}
                  onClick={() => setSettingsPopoverOpen(false)}
                  className="p-1 rounded text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {brands.length > 0 && onSelectBrand && (
                <div className="space-y-1">
                  <label className="block text-[10.5px] font-mono uppercase tracking-wider text-zinc-400">{tUi('board:copilotDrawer.brandPersona')}{' '}</label>
                  <ObsidianSelect
                    size="sm"
                    ariaLabel={tUi('board:ariaLabels.agentBrand')}
                    value={activeBrand?.id || ''}
                    onChange={onSelectBrand}
                    options={brands.map((b) => ({
                      value: b.id,
                      label: b.name,
                    }))}
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-[10.5px] font-mono uppercase tracking-wider text-zinc-400">{tUi('board:copilotDrawer.focusSpecialistSkill')}{' '}</label>
                <ObsidianSelect
                  size="sm"
                  ariaLabel={tUi('board:ariaLabels.agentFocusMode')}
                  value={activeSkillId ? `skill:${activeSkillId}` : focusPreset}
                  onChange={(val) => {
                    if (val === '__add_skill__') {
                      setSettingsPopoverOpen(false);
                      onOpenSkillTrainer?.();
                      return;
                    }
                    if (val.startsWith('skill:')) {
                      onSelectSkill?.(val.slice(6));
                    } else {
                      onSelectSkill?.(null);
                      setFocusPreset(val as ChatFocusPreset);
                    }
                  }}
                  options={[
                    ...FOCUS_OPTIONS.map<ObsidianSelectOption>((opt) => ({
                      value: opt.id,
                      label: localizedFocusLabel(opt.id, opt.label),
                      group: tUi('board:focusOptions.groupCore'),
                    })),
                    ...customSkills.map<ObsidianSelectOption>((sk) => ({
                      value: `skill:${sk.id}`,
                      label: `★ ${sk.name} (${sk.scope === 'today' ? tUi('board:focusOptions.scopeToday') : tUi('board:focusOptions.scopeExpert')})`,
                      group: tUi('board:focusOptions.groupSkills'),
                    })),
                    {
                      value: '__add_skill__',
                      label: tUi('board:focusOptions.addNewSkill'),
                      group: tUi('board:focusOptions.groupActions'),
                    },
                  ]}
                />
              </div>

              {activeSkill && (
                <div
                  data-testid="mr-copilot-active-skill-banner"
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-[#8b5cf6]/35 bg-[#0B0E11] text-xs"
                >
                  <div className="min-w-0 flex items-center gap-1.5 flex-1">
                    <GraduationCap className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" />
                    <span className="truncate font-medium text-zinc-100">{activeSkill.name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenSkillTrainer && (
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsPopoverOpen(false);
                          onOpenSkillTrainer();
                        }}
                        className="text-[11px] text-[#8b5cf6] hover:underline cursor-pointer"
                      >{tUi('board:copilotDrawer.inspect')}{' '}</button>
                    )}
                    <button
                      type="button"
                      title={tUi('board:copilotDrawer.clearActiveSkill')}
                      onClick={() => onSelectSkill?.(null)}
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-1 border-t border-white/[0.07] space-y-1.5">
                {onOpenSkillTrainer && (
                  <button
                    type="button"
                    data-testid="mr-copilot-add-skill-btn"
                    onClick={() => {
                      setSettingsPopoverOpen(false);
                      onOpenSkillTrainer();
                    }}
                    className="w-full min-h-[38px] flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-white/[0.08] bg-[#0B0E11] hover:border-white/[0.18] text-xs font-medium text-zinc-200 cursor-pointer transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <GraduationCap className="w-3.5 h-3.5 text-[#8b5cf6]" />
                      <span>{tUi('board:copilotDrawer.skillsTrainer')}</span>
                    </span>
                    <span className="text-[10.5px] font-mono text-zinc-400">
                      {customSkills.length > 0 ? `${customSkills.length} saved` : tUi('board:auto.research')}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="agent-memory-btn"
                  onClick={() => {
                    setSettingsPopoverOpen(false);
                    setHistoryOpen(false);
                    setMemoryOpen((v) => !v);
                    setConfirmClearMemory(false);
                  }}
                  className={`w-full min-h-[38px] flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    memoryOpen
                      ? 'border-[#8b5cf6]/50 bg-[#8b5cf6]/10 text-[#8b5cf6]'
                      : 'border-white/[0.08] bg-[#0B0E11] text-zinc-200 hover:border-white/[0.18]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Brain className="w-3.5 h-3.5 text-[#8b5cf6]" />
                    <span>{tUi('board:copilotDrawer.memoryBrandRules')}</span>
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-mono text-zinc-200 tabular-nums">
                    {memoryRuleCount}
                  </span>
                </button>
              </div>

              <div className="text-[10.5px] text-zinc-500 flex items-center justify-between pt-0.5">
                <span>{tUi('board:copilotDrawer.activeFocus')}</span>
                <span className="font-mono text-zinc-300 truncate max-w-[170px]">
                  {activeSkill ? activeSkill.name : activeFocusLabel}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Circular Analyzing Progress Ring / Format Locked / Retry Banner */}
      {inspirationStatus && (
        <InspirationAnalyzingBanner
          status={inspirationStatus}
          onRetry={onRetryInspirationAnalysis}
        />
      )}

      {/* ZONE 2 — Spacious Chat Canvas (History, Memory, Calm Empty State, or Live Conversation) */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-4 space-y-4 min-w-0"
      >
        {historyOpen ? (
          <div data-testid="agent-history-panel" className="space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">{tUi('board:copilotDrawer.chatHistory2')}{' '}</h3>
                <p className="text-[11px] text-zinc-400">{tUi('board:copilotDrawer.resumeSearchOrRenamePastAi')}{' '}</p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="px-2 py-1 rounded-md border border-white/[0.08] bg-[#121417] text-[11px] text-zinc-300 hover:text-white cursor-pointer"
              >{tUi('board:copilotDrawer.back')}{' '}</button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-testid="agent-history-search"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder={tUi('board:copilotDrawer.searchThreads')}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-white/[0.08] bg-[#121417] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#8b5cf6]/60"
              />
            </div>

            <div className="space-y-3">
              {groupThreadsByDateBucket(threads, historySearch).map((group) => (
                <div key={group.bucket} className="space-y-1.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 px-1 flex items-center gap-1.5">
                    <Clock className="w-3 h-3" />
                    <span>{group.bucket}</span>
                  </div>
                  <div className="space-y-1">
                    {group.threads.map((t) => {
                      const isCurrent = t.id === threadId;
                      const isRenaming = renamingThreadId === t.id;
                      return (
                        <div
                          key={t.id}
                          className={`group rounded-lg border px-2.5 py-2 transition-colors min-w-0 ${
                            isCurrent
                              ? 'border-[#8b5cf6]/50 bg-[#14171B]'
                              : 'border-white/[0.08] bg-[#121417] hover:border-white/[0.18]'
                          }`}
                        >
                          {isRenaming ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      const nextTitle = renameDraft.trim() || t.title;
                                      setThreads((prev) => {
                                        const updated = prev.map((x) =>
                                          x.id === t.id ? { ...x, title: nextTitle, autoTitled: true } : x
                                        );
                                        saveAgentThreadsToStorage(userId, updated, threadId, activeProfileId);
                                        return updated;
                                      });
                                      if (t.cloudThreadId || isUuidLike(t.id)) {
                                        void aiFetch('/api/copilot/threads', {
                                          method: 'POST',
                                          headers: { 'Content-Type': 'application/json' },
                                          body: JSON.stringify({
                                            threadId: t.cloudThreadId || t.id,
                                            profileId: activeProfileId,
                                            title: nextTitle,
                                          }),
                                        }).catch(() => undefined);
                                      }
                                      setRenamingThreadId(null);
                                    } else if (e.key === 'Escape') {
                                      setRenamingThreadId(null);
                                    }
                                  }}
                                  autoFocus
                                  className="flex-1 min-w-0 px-2 py-0.5 rounded border border-white/[0.16] bg-[#0B0C0E] text-xs text-white focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextTitle = renameDraft.trim() || t.title;
                                    setThreads((prev) => {
                                      const updated = prev.map((x) =>
                                        x.id === t.id ? { ...x, title: nextTitle, autoTitled: true } : x
                                      );
                                      saveAgentThreadsToStorage(userId, updated, threadId, activeProfileId);
                                      return updated;
                                    });
                                    if (t.cloudThreadId || isUuidLike(t.id)) {
                                      void aiFetch('/api/copilot/threads', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({
                                          threadId: t.cloudThreadId || t.id,
                                          profileId: activeProfileId,
                                          title: nextTitle,
                                        }),
                                      }).catch(() => undefined);
                                    }
                                    setRenamingThreadId(null);
                                  }}
                                  className="px-2 py-0.5 rounded bg-[#8b5cf6] text-[#0B0C0E] text-[10.5px] font-semibold cursor-pointer"
                                >{tUi('board:copilotDrawer.save')}{' '}</button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setThreadId(t.id);
                                    setMessages((t.messages as CopilotMessage[]) || []);
                                    setRollingSummary(t.rollingSummary || '');
                                    setContextScope(t.contextScope || 'auto');
                                    setActiveTabId(
                                      t.messages.length > 0 || (t.messageCount || 0) > 0 ? 'chat' : 'contextual'
                                    );
                                    setHistoryOpen(false);
                                    saveAgentThreadsToStorage(userId, threads, t.id, activeProfileId);
                                    const targetCloudId = t.cloudThreadId || (isUuidLike(t.id) ? t.id : '');
                                    if (
                                      targetCloudId &&
                                      (t.messages.length === 0 || (t.messageCount || 0) > t.messages.length)
                                    ) {
                                      void loadCloudMessagesForThread(targetCloudId, t.id);
                                    }
                                  }}
                                  className="flex-1 min-w-0 text-left cursor-pointer"
                                >
                                  <div className="text-xs font-medium text-zinc-100 truncate">
                                    {t.title}
                                  </div>
                                  <div className="text-[10px] font-mono text-zinc-500 mt-0.5 truncate">
                                    {Math.max(t.messages.length, t.messageCount || 0)}{' '}{tUi('board:copilotDrawer.msgsScope')}{' '}{t.contextScope}
                                  </div>
                                </button>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    aria-label={tUi('board:auto.rename', { v1: t.title })}
                                    onClick={() => {
                                      setRenamingThreadId(t.id);
                                      setRenameDraft(t.title);
                                    }}
                                    className="p-1 rounded text-zinc-500 hover:text-zinc-200 cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={tUi('board:auto.delete', { v1: t.title })}
                                    onClick={() => {
                                      if (t.cloudThreadId || isUuidLike(t.id)) {
                                        void aiFetch(
                                          `/api/copilot/threads/${encodeURIComponent(t.cloudThreadId || t.id)}`,
                                          { method: 'DELETE' }
                                        ).catch(() => undefined);
                                      }
                                      const remaining = threads.filter((x) => x.id !== t.id);
                                      const nextList =
                                        remaining.length > 0
                                          ? remaining
                                          : [createNewAgentThread({ userId, contextScope: 'auto' })];
                                      setThreads(nextList);
                                      if (t.id === threadId) {
                                        const fallback = nextList[0];
                                        setThreadId(fallback.id);
                                        setMessages((fallback.messages as CopilotMessage[]) || []);
                                        setRollingSummary(fallback.rollingSummary || '');
                                        setContextScope(fallback.contextScope || 'auto');
                                        setActiveTabId(
                                          fallback.messages.length > 0 ? 'chat' : 'contextual'
                                        );
                                        saveAgentThreadsToStorage(userId, nextList, fallback.id, activeProfileId);
                                      } else {
                                        saveAgentThreadsToStorage(userId, nextList, threadId, activeProfileId);
                                      }
                                    }}
                                    className="p-1 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              {groupThreadsByDateBucket(threads, historySearch).length === 0 && (
                <div className="text-center py-8 text-xs text-zinc-500">{tUi('board:copilotDrawer.noMatchingChatThreadsFound')}{' '}</div>
              )}
            </div>
          </div>
        ) : memoryOpen ? (
          <div data-testid="agent-memory-panel" className="space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">{tUi('board:copilotDrawer.unifiedAgentMemory')}{' '}</h3>
                <p className="text-[11px] text-zinc-400">{tUi('board:copilotDrawer.durableCreativePreferencesCameraGearRules')}{' '}</p>
              </div>
              <button
                type="button"
                onClick={() => setMemoryOpen(false)}
                className="px-2 py-1 rounded-md border border-white/[0.08] bg-[#121417] text-[11px] text-zinc-300 hover:text-white cursor-pointer"
              >{tUi('board:copilotDrawer.back')}{' '}</button>
            </div>

            {/* Add Memory Rule Form */}
            {onUpdateCreatorMemory && (
              <div className="rounded-xl border border-white/[0.08] bg-[#121417] p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="w-40 shrink-0">
                    <ObsidianSelect
                      size="sm"
                      ariaLabel={tUi('board:ariaLabels.memoryRuleGroup')}
                      value={newMemoryGroup}
                      onChange={(val) => setNewMemoryGroup(val as AgentMemoryUiGroup)}
                      options={AGENT_MEMORY_GROUP_META.map((g) => ({
                        value: g.id,
                        label: g.label,
                      }))}
                    />
                  </div>
                  <label className="inline-flex items-center gap-1 text-[11px] text-zinc-300 cursor-pointer ml-auto">
                    <input
                      type="checkbox"
                      checked={newMemoryPinned}
                      onChange={(e) => setNewMemoryPinned(e.target.checked)}
                      className="accent-[#8b5cf6]"
                    />{tUi('board:copilotDrawer.pin')}{' '}</label>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    data-testid="agent-memory-add-input"
                    value={newMemoryText}
                    onChange={(e) => setNewMemoryText(e.target.value)}
                    placeholder={tUi('board:copilotDrawer.addRuleEGAlwaysKeep')}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-[#0B0C0E] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#8b5cf6]/60"
                  />
                  <button
                    type="button"
                    data-testid="agent-memory-add-btn"
                    disabled={!newMemoryText.trim()}
                    onClick={() => {
                      const trimmed = newMemoryText.trim();
                      if (!trimmed) return;
                      const merged = mergeCreatorMemoryDeterministic({
                        currentMemory: creatorMemory || createEmptyCreatorMemoryStore(),
                        newSignals: [
                          {
                            category: mapAgentUiGroupToCategory(newMemoryGroup),
                            memoryGroup: newMemoryGroup,
                            text: trimmed,
                            source: 'user',
                            pinned: newMemoryPinned,
                            priority: newMemoryPinned ? 95 : 85,
                          },
                        ],
                      });
                      onUpdateCreatorMemory(merged);
                      setNewMemoryText('');
                      setNewMemoryPinned(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#8b5cf6] text-[#0B0C0E] text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer shrink-0"
                  >{tUi('board:copilotDrawer.add')}{' '}</button>
                </div>
              </div>
            )}

            {/* Grouped Memory Rules */}
            {(() => {
              const grouped = groupCreatorMemoryForAgentModal(creatorMemory);
              const totalCount = countCreatorMemoryRules(creatorMemory);
              const updateRules = (mutateRule: (r: CreatorMemoryRule) => CreatorMemoryRule | null) => {
                if (!onUpdateCreatorMemory) return;
                const store = sanitizeCreatorMemoryStore(creatorMemory);
                const applyCat = (list: CreatorMemoryRule[]) =>
                  list.map(mutateRule).filter((r): r is CreatorMemoryRule => r !== null);
                onUpdateCreatorMemory(
                  sanitizeCreatorMemoryStore({
                    ...store,
                    provenPatterns: applyCat(store.provenPatterns),
                    avoidList: applyCat(store.avoidList),
                    activeContext: applyCat(store.activeContext),
                    updatedAtIso: new Date().toISOString(),
                  })
                );
              };

              return (
                <div className="space-y-3">
                  {AGENT_MEMORY_GROUP_META.map((meta) => {
                    const rules = grouped[meta.id] || [];
                    return (
                      <div key={meta.id} className="space-y-1.5">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                            {meta.label} ({rules.length})
                          </span>
                        </div>
                        {rules.length === 0 ? (
                          <div className="px-3 py-2 rounded-lg border border-white/[0.06] bg-[#121417]/60 text-[11px] text-zinc-500">{tUi('board:copilotDrawer.noSavedItemsYet')}{' '}{meta.description}
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {rules.map((rule) => (
                              <div
                                key={rule.id}
                                className="rounded-lg border border-white/[0.08] bg-[#121417] px-2.5 py-2 space-y-1.5 min-w-0"
                              >
                                {editingRuleId === rule.id ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={editingRuleText}
                                      onChange={(e) => setEditingRuleText(e.target.value)}
                                      className="flex-1 min-w-0 px-2 py-1 rounded border border-white/[0.16] bg-[#0B0C0E] text-xs text-white focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextTxt = editingRuleText.trim();
                                        if (nextTxt) {
                                          updateRules((r) =>
                                            r.id === rule.id
                                              ? {
                                                  ...r,
                                                  text: nextTxt,
                                                  updatedAtIso: new Date().toISOString(),
                                                }
                                              : r
                                          );
                                        }
                                        setEditingRuleId(null);
                                      }}
                                      className="px-2 py-1 rounded bg-[#8b5cf6] text-[#0B0C0E] text-[10.5px] font-semibold cursor-pointer"
                                    >{tUi('board:copilotDrawer.save')}{' '}</button>
                                  </div>
                                ) : (
                                  <div className="flex items-start justify-between gap-2 min-w-0">
                                    <p className="text-xs text-zinc-200 leading-relaxed break-words flex-1 min-w-0">
                                      {rule.text}
                                    </p>
                                    {onUpdateCreatorMemory && (
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          title={rule.pinned ? tUi('board:auto.unpinRule') : tUi('board:auto.pinRule')}
                                          aria-label={rule.pinned ? tUi('board:auto.unpinMemoryRule') : tUi('board:auto.pinMemoryRule')}
                                          onClick={() =>
                                            updateRules((r) =>
                                              r.id === rule.id
                                                ? { ...r, pinned: !r.pinned, priority: !r.pinned ? 95 : 65 }
                                                : r
                                            )
                                          }
                                          className={`p-1 rounded cursor-pointer ${
                                            rule.pinned
                                              ? 'text-[#8b5cf6]'
                                              : 'text-zinc-500 hover:text-zinc-200'
                                          }`}
                                        >
                                          <Pin className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={tUi('board:copilotDrawer.editMemoryRule')}
                                          onClick={() => {
                                            setEditingRuleId(rule.id);
                                            setEditingRuleText(rule.text);
                                          }}
                                          className="p-1 rounded text-zinc-500 hover:text-zinc-200 cursor-pointer"
                                        >
                                          <Edit3 className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={tUi('board:copilotDrawer.deleteMemoryRule')}
                                          onClick={() =>
                                            updateRules((r) => (r.id === rule.id ? null : r))
                                          }
                                          className="p-1 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {totalCount > 0 && onUpdateCreatorMemory && (
                    <div className="pt-2 border-t border-white/[0.07] flex justify-end">
                      {confirmClearMemory ? (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-zinc-400">{tUi('board:copilotDrawer.clearAllRules')}</span>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateCreatorMemory(createEmptyCreatorMemoryStore());
                              setConfirmClearMemory(false);
                            }}
                            className="px-2 py-0.5 rounded bg-red-500/20 border border-red-500/40 text-red-200 text-[11px] cursor-pointer"
                          >{tUi('board:copilotDrawer.confirmClear')}{' '}</button>
                          <button
                            type="button"
                            onClick={() => setConfirmClearMemory(false)}
                            className="px-2 py-0.5 text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                          >{tUi('board:copilotDrawer.cancel')}{' '}</button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClearMemory(true)}
                          className="text-[11px] text-zinc-500 hover:text-red-400 cursor-pointer"
                        >{tUi('board:copilotDrawer.clearAllMemory')}{' '}</button>
                      )}
                    </div>
                  )}
                  {/* Phase 3: Learned Episodic Memories Section with 1-tap Forget */}
                  <div
                    data-testid="agent-episodic-memories-section"
                    className="pt-3 border-t border-white/[0.08] space-y-2"
                  >
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#8b5cf6]">{tUi('board:copilotDrawer.learnedFromRecentChats')}{episodicMemories.length})
                      </span>
                      <span className="text-[10px] text-zinc-500">{tUi('board:copilotDrawer.creatorDnaAlwaysTakesPriority')}</span>
                    </div>
                    {loadingEpisodicMemories ? (
                      <div className="px-3 py-2 rounded-lg border border-white/[0.06] bg-[#121417]/60 text-[11px] text-zinc-500">{tUi('board:copilotDrawer.loadingLearnedMemories')}{' '}</div>
                    ) : episodicMemories.length === 0 ? (
                      <div className="px-3 py-2 rounded-lg border border-white/[0.06] bg-[#121417]/60 text-[11px] text-zinc-500">{tUi('board:copilotDrawer.noAutomaticEpisodicMemoriesYetAs')}{' '}</div>
                    ) : (
                      <div className="space-y-1.5">
                        {episodicMemories.map((mem) => (
                          <div
                            key={mem.id}
                            data-testid="agent-episodic-memory-item"
                            className="flex items-start justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#121417] px-2.5 py-2 min-w-0"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[9.5px] font-mono uppercase text-zinc-300">
                                  {mem.category}
                                </span>
                                {mem.expires_at && (
                                  <span className="text-[9.5px] text-zinc-500">{tUi('board:copilotDrawer.expires')}{' '}{new Date(mem.expires_at).toLocaleDateString(getIntlLocale(uiLanguage))}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11.5px] text-zinc-200 leading-snug break-words">
                                {mem.fact_text}
                              </p>
                            </div>
                            <button
                              type="button"
                              data-testid="agent-episodic-forget-btn"
                              disabled={dismissingMemoryId === mem.id}
                              onClick={async () => {
                                setDismissingMemoryId(mem.id);
                                try {
                                  const resp = await aiFetch(
                                    `/api/copilot/memories/${encodeURIComponent(mem.id)}?profileId=${encodeURIComponent(activeProfileId)}`,
                                    { method: 'DELETE' }
                                  );
                                  if (resp.ok) {
                                    setEpisodicMemories((prev) => prev.filter((item) => item.id !== mem.id));
                                  }
                                } finally {
                                  setDismissingMemoryId((curr) => (curr === mem.id ? null : curr));
                                }
                              }}
                              className="px-2 py-1 rounded border border-white/[0.10] bg-[#0B0C0E] hover:border-red-500/40 text-[10px] text-zinc-400 hover:text-red-300 cursor-pointer shrink-0 disabled:opacity-40"
                            >
                              {dismissingMemoryId === mem.id ? '…' : tUi('board:auto.forget')}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        ) : messages.length === 0 ? (
          <div className="min-h-full flex flex-col justify-center items-center text-center space-y-5 py-6 px-2 min-w-0">
            <div className="space-y-2 max-w-sm">
              <div className="w-11 h-11 mx-auto rounded-xl flex items-center justify-center border border-white/[0.10] bg-[#191a1f] text-[#8b5cf6]">
                <Sparkles className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-display font-semibold tracking-tight text-[#F3F5F7]">{tUi('board:copilotDrawer.hey')}{' '}{greetingName}
              </h2>
              <p className="text-xs text-[#8D99A6] leading-relaxed">
                {pinnedHeadline ? (
                  <>{tUi('board:copilotDrawer.adaptedTo')}{' '}
                    <span className="font-medium text-[#F3F5F7]">{pinnedHeadline}</span>
                  </>
                ) : isDiscoveryScopeActive ? (
                  <span className="font-medium text-zinc-300">{tUi('board:copilotDrawer.unbiasedViralResearchLiveVideoDiscovery')}{' '}</span>
                ) : (
                  <>{tUi('board:copilotDrawer.readyIn')}{' '}
                    <span className="font-medium text-zinc-200">
                      {creatorProfile?.radarProfile?.nicheLabel ||
                        creatorProfile?.aiContext?.nicheLabel ||
                        creatorProfile?.niche ||
                        activeViewLabel}
                    </span>
                  </>
                )}
              </p>
            </div>

            {/* Phase 3: Zero-Token Proactive Director Chips (<=3 prioritized chips, 5m cached) */}
            {!isDiscoveryScopeActive && proactiveNudges.length > 0 && (
              <div
                data-testid="copilot-proactive-nudges"
                className="w-full max-w-md space-y-1.5 text-left min-w-0"
              >
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#8b5cf6] px-1">{tUi('board:copilotDrawer.directorSNextMoves')}{' '}</div>
                <div className="space-y-1.5">
                  {proactiveNudges.slice(0, 3).map((nudge: any) => (
                    <button
                      key={nudge.id}
                      type="button"
                      data-testid={`copilot-proactive-nudge-${nudge.id}`}
                      onClick={() => {
                        if (nudge.navigateTarget && nudge.navigateTarget.targetView) {
                          dispatchAgentUiCommand({
                            command: 'navigate',
                            ...(nudge.navigateTarget as any),
                          });
                          if (typeof window !== 'undefined' && window.innerWidth < 768) {
                            onClose();
                          }
                          return;
                        }
                        setContextScope('workspace');
                        void handleSend(nudge.prompt);
                      }}
                      className="w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border border-[#8b5cf6]/25 bg-[#12161C] hover:border-[#8b5cf6]/60 hover:bg-[#171D25] text-left transition-colors cursor-pointer min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-[#F3F5F7] truncate">
                            {nudge.title || nudge.label}
                          </span>
                          {nudge.badge && (
                            <span className="px-1.5 py-0.5 rounded bg-[#8b5cf6]/15 text-[#8b5cf6] text-[9.5px] font-mono uppercase shrink-0">
                              {nudge.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {nudge.subtitle || nudge.detail}
                        </p>
                      </div>
                      <ArrowUp className="w-3.5 h-3.5 text-[#8b5cf6] rotate-45 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 4 Compact Wrapping Starter Prompt Pills (Zero right-edge clipping) */}
            <div
              data-testid="mr-copilot-suggestions-grid"
              className="flex flex-wrap items-center justify-center gap-2 max-w-md min-w-0"
            >
              {starterPills.map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  data-testid={`copilot-starter-${pill.id}`}
                  onClick={() => {
                    setQuickMode(pill.id);
                    if (pill.id === 'hook-rewrite') setFocusPreset('hook-specialist');
                    else if (pill.id === 'strategy') setFocusPreset('deep-strategist');
                    else setFocusPreset('poppy-balanced');
                    void handleSend(pill.prompt, pill.id);
                  }}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl border border-white/[0.10] bg-[#13181E] hover:border-[#8b5cf6]/60 hover:bg-[#182028] text-xs font-medium text-[#F3F5F7] transition-colors cursor-pointer"
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4 min-w-0">
            {messages.map((msg) => {
              const latestStep =
                msg.steps && msg.steps.length > 0 ? msg.steps[msg.steps.length - 1] : null;
              const minimalPhaseLabel = mapCopilotToolToMinimalPhase(
                latestStep?.toolName || latestStep?.label
              );
              const showPlayableVideos =
                Array.isArray(msg.discoveredVideos) && msg.discoveredVideos.length >= 2;
              const msgActionVisibility = shouldShowCopilotReplyActions({
                replyText: msg.text,
                isErrorOrFallback: msg.isErrorOrFallback,
                wasStopped: msg.wasStopped,
                suppressActionCards: msg.suppressActionCards,
                proposedPreferencesCount: msg.proposedPreferences?.length ?? 0,
                discoveredVideosCount: msg.discoveredVideos?.length ?? 0,
                mutationsCount: msg.mutations?.length ?? 0,
                pendingConfirmationsCount: msg.pendingConfirmations?.length ?? 0,
                videoSearchZeroResults: msg.videoSearchZeroResults,
              });

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col min-w-0 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`rounded-xl px-3.5 py-3 text-[13px] leading-relaxed min-w-0 max-w-full overflow-x-hidden ${
                      msg.role === 'user'
                        ? 'max-w-[88%] bg-[#1A1D22] border border-white/[0.12] text-[#F8FAFC] whitespace-pre-wrap break-words'
                        : 'w-full bg-[#121417] border border-white/[0.08] text-[#F3F4F6]'
                    }`}
                  >
                    {msg.imageDataUrl && (
                      <img
                        src={msg.imageDataUrl}
                        alt={tUi('board:copilotDrawer.attachedVisual')}
                        className="w-full max-h-44 object-contain rounded-lg mb-2 border border-white/10"
                      />
                    )}

                    {/* Minimal 1-Line Live Status Indicator — shown ONLY while streaming, completely removed when done */}
                    {msg.role === 'assistant' && msg.isStreaming && (
                      <div
                        data-testid="copilot-minimal-loading-status"
                        className="flex items-center justify-between gap-2 py-0.5 min-w-0"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#8b5cf6] animate-pulse shrink-0" />
                          <span className="text-xs font-medium text-zinc-300 truncate">
                            {minimalPhaseLabel}
                          </span>
                        </div>
                        <button
                          type="button"
                          data-testid="copilot-stop-btn"
                          onClick={handleStopGeneration}
                          title={tUi('board:copilotDrawer.stop')}
                          aria-label={tUi('board:copilotDrawer.stopGeneration')}
                          className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors shrink-0 cursor-pointer"
                        >
                          <Square className="w-3 h-3 fill-current" />
                        </button>
                      </div>
                    )}

                    {/* Pre-Export Format Badge + Lossless Export Bar above generated scripts */}
                    {msg.role === 'assistant' &&
                      !msg.isStreaming &&
                      !msg.isErrorOrFallback &&
                      !msg.suppressActionCards &&
                      !(msg.proposedPreferences && msg.proposedPreferences.length > 0) &&
                      !msg.brainstormBrief &&
                      (msg.structuredScript || isLikelyScriptDraftReply(msg.text)) &&
                      (() => {
                        const basePayload =
                          msg.structuredScript ||
                          extractTypedScriptFromAssistantText({
                            text: msg.text,
                            titleHint: activeProjectContext?.title || 'AI Agent Script',
                          });
                        if (!validateStructuredScriptImport(basePayload).valid) {
                          return null;
                        }
                        const activeExportFormat: AgentScriptFormat =
                          messageFormatOverrides[msg.id] || basePayload.format;
                        const exportPayload: TypedAgentScriptPayload = {
                          ...basePayload,
                          format: activeExportFormat,
                        };
                        const isMenuOpen = openFormatDropdownMsgId === msg.id;
                        return (
                          <div
                            data-testid="ai-agent-script-export-bar"
                            className="mb-2.5 pb-2 border-b border-[#222B35] flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="relative">
                              <button
                                type="button"
                                data-testid={`ai-agent-format-badge-${msg.id}`}
                                aria-expanded={isMenuOpen}
                                onClick={() =>
                                  setOpenFormatDropdownMsgId(isMenuOpen ? null : msg.id)
                                }
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#222B35] bg-[#0B0E11] hover:border-[#8b5cf6]/50 text-[11px] font-mono text-[#8b5cf6] cursor-pointer transition-colors"
                              >
                                <span className="text-[#94A3B8]">{tUi('board:copilotDrawer.format')}</span>
                                <span className="font-semibold">
                                  {getLocalizedAgentScriptFormatMeta(activeExportFormat, tUi).shortLabel}
                                </span>
                                <ChevronDown className="w-3 h-3 text-[#94A3B8]" />
                              </button>
                              {isMenuOpen && (
                                <div className="absolute left-0 top-full mt-1 z-30 w-52 rounded-lg border border-[#222B35] bg-[#13181E] shadow-xl p-1 space-y-0.5">
                                  {ALL_AGENT_SCRIPT_FORMATS.map((fmt) => {
                                    const chosen = activeExportFormat === fmt;
                                    return (
                                      <button
                                        key={fmt}
                                        type="button"
                                        onClick={() => {
                                          setMessageFormatOverrides((prev) => ({
                                            ...prev,
                                            [msg.id]: fmt,
                                          }));
                                          setOpenFormatDropdownMsgId(null);
                                        }}
                                        className={`w-full text-left px-2.5 py-1.5 rounded-md text-[11px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                          chosen
                                            ? 'bg-[#123138] text-[#F4F6F8] font-medium'
                                            : 'text-[#CBD5E1] hover:bg-white/[0.05]'
                                        }`}
                                      >
                                        <span>{getLocalizedAgentScriptFormatMeta(fmt, tUi).label}</span>
                                        {chosen && <Check className="w-3 h-3 text-[#38B27A]" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              {onDropReplyToBoard && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onDropReplyToBoard(exportPayload.title, msg.text)
                                  }
                                  className="px-2 py-1 rounded-lg border border-[#222B35] bg-[#0B0E11] hover:border-[#3A4754] text-[10.5px] font-medium text-[#CBD5E1] hover:text-white cursor-pointer transition-colors"
                                >{tUi('board:copilotDrawer.dropToBoard')}{' '}</button>
                              )}
                              {onCreateScriptFromCopilot && (
                                <button
                                  type="button"
                                  data-testid="ai-agent-export-script-btn"
                                  onClick={() =>
                                    void Promise.resolve(
                                      onCreateScriptFromCopilot(exportPayload.title, msg.text, {
                                        typedScript: exportPayload,
                                        productionFormat:
                                          mapAgentFormatToProductionFormat(activeExportFormat),
                                      })
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-[#8b5cf6] hover:bg-[#8b5cf6] text-[#0B0E11] text-[10.5px] font-semibold cursor-pointer transition-colors shadow-sm"
                                >{tUi('board:copilotDrawer.exportToScriptStudio')}{' '}</button>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                    {msg.role === 'assistant' ? (
                      msg.text ? (
                        <StructuredAiMessage text={msg.text} />
                      ) : null
                    ) : (
                      <div className="break-words">{msg.text}</div>
                    )}

                    {/* Interactive 4-Question Strategy Brief Card (Brainstorm Mode) */}
                    {msg.role === 'assistant' && !msg.isStreaming && msg.brainstormBrief && (
                      <BrainstormBriefCard
                        brief={msg.brainstormBrief}
                        isLocked={Boolean(msg.briefLocked)}
                        isSending={isSending}
                        onDropBriefToBoard={
                          onDropReplyToBoard
                            ? (briefData) => {
                                onDropReplyToBoard(
                                  `Brief · ${briefData.ideaSummary.slice(0, 56)}`,
                                  formatApprovedBriefToBoardMarkdown(briefData)
                                );
                              }
                            : undefined
                        }
                        onLockAndWrite={(lockedBrief) => {
                          setApprovedBrief(lockedBrief);
                          setBrainstormMode(false);
                          setMessages((prev) =>
                            prev.map((m) =>
                              m.id === msg.id ? { ...m, briefLocked: true } : m
                            )
                          );
                          void handleSend(formatApprovedBriefPrompt(lockedBrief), undefined, {
                            approvedBriefOverride: lockedBrief,
                            brainstormModeOverride: false,
                          });
                        }}
                      />
                    )}

                    {/* Clickable Created/Updated Asset Links (Monochrome) */}
                    {msg.mutations && msg.mutations.length > 0 && (
                      <div
                        data-testid="copilot-mutations-card"
                        className="mt-3 pt-2.5 border-t border-white/[0.07] space-y-1.5 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">{tUi('board:copilotDrawer.updated')}{msg.mutations.length})
                          </span>
                          {msg.undoSnapshotId && onUndoAgentEdit && (
                            <button
                              type="button"
                              data-testid="copilot-undo-ai-edit-btn"
                              disabled={Boolean(msg.undone) || undoingMsgId === msg.id}
                              onClick={async () => {
                                if (msg.undone || undoingMsgId === msg.id) return;
                                setUndoingMsgId(msg.id);
                                setUndoErrorByMsgId((prev) => {
                                  if (!prev[msg.id]) return prev;
                                  const next = { ...prev };
                                  delete next[msg.id];
                                  return next;
                                });
                                try {
                                  const result = await Promise.resolve(
                                    onUndoAgentEdit(msg.undoSnapshotId!)
                                  );
                                  if (result && result.ok === false) {
                                    setUndoErrorByMsgId((prev) => ({
                                      ...prev,
                                      [msg.id]:
                                        result.error ||
                                        'Could not undo changes in cloud storage. Please retry.',
                                    }));
                                  } else {
                                    setMessages((prev) =>
                                      prev.map((m) =>
                                        m.id === msg.id ? { ...m, undone: true } : m
                                      )
                                    );
                                  }
                                } catch (err) {
                                  setUndoErrorByMsgId((prev) => ({
                                    ...prev,
                                    [msg.id]:
                                      err instanceof Error
                                        ? err.message
                                        : 'Undo rollback failed. Please retry.',
                                  }));
                                } finally {
                                  setUndoingMsgId((curr) => (curr === msg.id ? null : curr));
                                }
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer transition-colors shrink-0 ${
                                msg.undone
                                  ? 'border-white/[0.06] text-zinc-500 cursor-default'
                                  : undoingMsgId === msg.id
                                    ? 'border-[#8b5cf6]/40 bg-[#8b5cf6]/10 text-[#8b5cf6] cursor-wait'
                                    : 'border-white/[0.12] bg-white/[0.04] text-zinc-300 hover:text-white hover:border-white/[0.22]'
                              }`}
                            >
                              <Undo2 className="w-2.5 h-2.5" />
                              <span>
                                {msg.undone
                                  ? tUi('board:copilotDrawer.undone')
                                  : undoingMsgId === msg.id
                                    ? 'Undoing...'
                                    : msg.undoLabel || tUi('board:canvas.undo')}
                              </span>
                            </button>
                          )}
                        </div>
                        {undoErrorByMsgId[msg.id] && (
                          <div
                            role="alert"
                            data-testid="copilot-undo-error-banner"
                            className="px-2.5 py-1.5 rounded-md border border-red-500/35 bg-red-500/10 text-[11px] text-red-200"
                          >
                            {undoErrorByMsgId[msg.id]}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1.5 min-w-0">
                          {msg.mutations.filter((mut) => Boolean(mut.assetLink)).map((mut) => (
                            <button
                              key={mut.id}
                              type="button"
                              data-testid={`copilot-open-asset-${mut.assetLink!.kind}`}
                              onClick={() => mut.assetLink && onNavigateAssetLink?.(mut.assetLink)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.10] bg-[#0B0C0E] hover:border-[#8b5cf6]/50 text-zinc-200 hover:text-white text-[11px] font-medium cursor-pointer transition-colors max-w-full min-w-0"
                            >
                              <Check className="w-3 h-3 text-[#8b5cf6] shrink-0" />
                              <span className="truncate">{mut.assetLink!.label}</span>
                              <ExternalLink className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Explicit "Save as New Draft" button for read-only conversational structured script replies */}
                    {msg.role === 'assistant' &&
                      !msg.isStreaming &&
                      !msg.isErrorOrFallback &&
                      !msg.suppressActionCards &&
                      !(msg.proposedPreferences && msg.proposedPreferences.length > 0) &&
                      !msg.brainstormBrief &&
                      onCreateScriptFromCopilot &&
                      !(msg.mutations || []).some((m) => m.kind === 'upsert_script') &&
                      (() => {
                        const draftable = extractDraftableScriptFromReply(msg.text);
                        if (!draftable) return null;
                        const preValidatedTyped = extractTypedScriptFromAssistantText({
                          text: draftable.content,
                          titleHint: draftable.title,
                        });
                        if (!validateStructuredScriptImport(preValidatedTyped).valid) return null;
                        const alreadySaved = Boolean(savedDraftMsgIds[msg.id]);
                        return (
                          <div className="mt-2.5 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
                            <span className="text-[10.5px] text-zinc-400">{tUi('board:copilotDrawer.chatOnlyDraftNothingSavedTo')}{' '}</span>
                            <button
                              type="button"
                              data-testid="ai-agent-save-new-draft-btn"
                              disabled={alreadySaved}
                              onClick={() => {
                                setSavedDraftMsgIds((prev) => ({ ...prev, [msg.id]: true }));
                                void Promise.resolve(
                                  onCreateScriptFromCopilot(draftable.title, draftable.content, {
                                    typedScript: preValidatedTyped,
                                    productionFormat: mapAgentFormatToProductionFormat(
                                      preValidatedTyped.format
                                    ),
                                  })
                                );
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10.5px] font-semibold transition-colors cursor-pointer shrink-0 ${
                                alreadySaved
                                  ? 'border border-emerald-500/35 bg-emerald-500/12 text-emerald-300 cursor-default'
                                  : 'bg-[#8b5cf6] hover:bg-[#8b5cf6] text-[#0B0E11]'
                              }`}
                            >
                              {alreadySaved ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>{tUi('board:copilotDrawer.savedAsNewDraft')}</span>
                                </>
                              ) : (
                                <span>{tUi('board:copilotDrawer.saveAsNewDraft')}</span>
                              )}
                            </button>
                          </div>
                        );
                      })()}

                    {/* Inline Confirm / Cancel Card for Destructive Actions */}
                    {msg.pendingConfirmations && msg.pendingConfirmations.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-white/[0.07] space-y-2 min-w-0">
                        {msg.pendingConfirmations.map((conf) => {
                          const resolution = msg.resolvedConfirmations?.[conf.id];
                          return (
                            <div
                              key={conf.id}
                              data-testid="copilot-confirm-card"
                              className="p-2.5 rounded-lg border border-[#8b5cf6]/35 bg-[#0B0C0E] space-y-2"
                            >
                              <div className="text-xs font-semibold text-[#F3F4F6]">{conf.title}</div>
                              <p className="text-[11px] text-zinc-400 leading-relaxed">
                                {conf.description}
                              </p>
                              {resolution ? (
                                <div className="text-[11px] font-mono text-zinc-300">
                                  {resolution === 'confirmed'
                                    ? tUi('board:auto.confirmedExecuted')
                                    : tUi('board:auto.cancelledNothingModified')}
                                </div>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    data-testid="copilot-confirm-destructive-btn"
                                    onClick={() => {
                                      onConfirmPendingDestructiveAction?.(conf);
                                      setMessages((prev) =>
                                        prev.map((m) =>
                                          m.id === msg.id
                                            ? {
                                                ...m,
                                                resolvedConfirmations: {
                                                  ...(m.resolvedConfirmations || {}),
                                                  [conf.id]: 'confirmed',
                                                },
                                              }
                                            : m
                                        )
                                      );
                                    }}
                                    className="px-2.5 py-1 rounded bg-[#8b5cf6] hover:opacity-90 text-[#0B0C0E] text-[11px] font-semibold cursor-pointer"
                                  >{tUi('board:copilotDrawer.confirm')}{' '}</button>
                                  <button
                                    type="button"
                                    data-testid="copilot-cancel-destructive-btn"
                                    onClick={() => {
                                      setMessages((prev) =>
                                        prev.map((m) =>
                                          m.id === msg.id
                                            ? {
                                                ...m,
                                                resolvedConfirmations: {
                                                  ...(m.resolvedConfirmations || {}),
                                                  [conf.id]: 'cancelled',
                                                },
                                              }
                                            : m
                                        )
                                      );
                                    }}
                                    className="px-2.5 py-1 rounded border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 text-[11px] font-medium cursor-pointer"
                                  >{tUi('board:copilotDrawer.cancel')}{' '}</button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Set 4: Inline Confirm-to-Save Creator Brain Preference Card */}
                    {msg.role === 'assistant' &&
                      ((msg.proposedPreferences && msg.proposedPreferences.length > 0) ||
                        (msg.committedPreferences && msg.committedPreferences.length > 0)) && (
                        <BrainPreferenceConfirmCard
                          profileId={activeProfileId}
                          profileName={
                            activeProfileName ||
                            creatorProfile?.brandIdentity?.brandName ||
                            activeBrand?.name ||
                            'Creator Studio'
                          }
                          proposals={msg.proposedPreferences || []}
                          committedProposals={msg.committedPreferences}
                          cardState={msg.preferenceCardState}
                          clientBaseline={{
                            tabooWords: activePersonalization?.identityVoice?.tabooWords || [],
                            dislikedFormats:
                              activePersonalization?.aiWorkspace?.dislikedFormats || [],
                            dislikedStyles:
                              activePersonalization?.aiWorkspace?.dislikedStyles || [],
                            dislikedArchetypes:
                              activePersonalization?.aiWorkspace?.dislikedArchetypes || [],
                            creatorMemory: creatorMemory || undefined,
                          }}
                          onCommitSuccess={(updated, savedItems) => {
                            onApplyBrainPreferencesUpdate?.(activeProfileId, updated);
                            setMessages((prev) =>
                              prev.map((m) =>
                                m.id === msg.id
                                  ? {
                                      ...m,
                                      committedPreferences: savedItems,
                                      preferenceCardState: 'saved',
                                    }
                                  : m
                              )
                            );
                          }}
                          onUndoSuccess={(updated) => {
                            onApplyBrainPreferencesUpdate?.(activeProfileId, updated);
                            setMessages((prev) =>
                              prev.map((m) =>
                                m.id === msg.id
                                  ? {
                                      ...m,
                                      preferenceCardState: 'undone',
                                    }
                                  : m
                              )
                            );
                          }}
                          onDismiss={() => {
                            setMessages((prev) =>
                              prev.map((m) =>
                                m.id === msg.id
                                  ? {
                                      ...m,
                                      preferenceCardState: 'dismissed',
                                    }
                                  : m
                              )
                            );
                          }}
                        />
                      )}

                    {/* 1-Click Refined Search Chips (shown when live video search found 0 verified matches) */}
                    {msg.role === 'assistant' &&
                      !msg.isStreaming &&
                      msg.retrySearchChips &&
                      msg.retrySearchChips.length > 0 && (
                        <div
                          data-testid="copilot-retry-search-chips"
                          className="mt-3 pt-2.5 border-t border-white/[0.07] space-y-1.5 min-w-0"
                        >
                          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">{tUi('board:copilotDrawer.refinedSearch')}{' '}</div>
                          <div className="flex flex-wrap gap-1.5 min-w-0">
                            {msg.retrySearchChips.map((chip) => (
                              <button
                                key={chip.id}
                                type="button"
                                data-testid={`copilot-retry-chip-${chip.id}`}
                                onClick={() => void handleSend(chip.prompt)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.12] bg-[#0B0C0E] hover:border-[#8b5cf6]/50 text-zinc-200 hover:text-white text-[11px] font-medium cursor-pointer transition-colors max-w-full"
                              >
                                <Search className="w-3 h-3 text-[#8b5cf6] shrink-0" />
                                <span className="truncate">{localizeAgentChipText(chip.label, tUi)}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                    {/* Subtle Next-Move Chips (strictly suppressed on error/empty/fallback/zero-video states) */}
                    {msg.role === 'assistant' &&
                      !msg.isStreaming &&
                      msgActionVisibility.showNextMoves &&
                      msg.nextMoveChips &&
                      msg.nextMoveChips.length > 0 && (
                        <div
                          data-testid="copilot-next-move-chips"
                          className="mt-3 pt-2.5 border-t border-white/[0.07] space-y-1.5 min-w-0"
                        >
                          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">{tUi('board:copilotDrawer.nextMoves')}{' '}</div>
                          <div className="flex flex-wrap gap-1.5 min-w-0">
                            {msg.nextMoveChips
                              .filter(
                                (chip) =>
                                  msgActionVisibility.allowAdaptToWorkflow ||
                                  chip.id !== 'adapt-to-my-workflow'
                              )
                              .map((chip) => (
                                <button
                                  key={chip.id}
                                  type="button"
                                  data-testid={`copilot-next-move-chip-${chip.id}`}
                                  onClick={() => {
                                    if (chip.id === 'adapt-to-my-workflow') {
                                      setContextScope('workspace');
                                    }
                                    if (onTriggerNextMoveChip) {
                                      onTriggerNextMoveChip(chip);
                                    } else if (chip.prompt) {
                                      void handleSend(chip.prompt);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.10] bg-[#0B0C0E] hover:border-white/[0.22] text-zinc-300 hover:text-white text-[11px] font-medium cursor-pointer transition-colors max-w-full"
                                >
                                  <Sparkles className="w-3 h-3 text-[#8b5cf6] shrink-0" />
                                  <span className="truncate">{localizeAgentChipText(chip.label, tUi)}</span>
                                </button>
                              ))}
                          </div>
                        </div>
                      )}

                    {/* Hand 3: Live Production Chain Progress Card + 1-Tap Undo Entire Chain */}
                    {msg.role === 'assistant' &&
                      msg.chainSteps &&
                      msg.chainSteps.length > 0 && (
                        <div
                          data-testid="copilot-chain-progress-card"
                          className="mt-3 rounded-[10px] bg-[#0B0E11] border border-[#222B35] p-3 space-y-2.5 min-w-0 overflow-x-hidden"
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#222B35]/80 min-w-0">
                            <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#8b5cf6] truncate">
                              <Layers className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">
                                {msg.isStreaming ? tUi('board:auto.productionChainRunning') : tUi('board:auto.productionChain')}
                              </span>
                            </span>
                            <span className="font-mono text-[10px] tabular-nums text-[#8D99A6] shrink-0">
                              {msg.chainSteps.filter((s) => s.status === 'done').length}/
                              {msg.chainSteps.length}{' '}{tUi('board:copilotDrawer.steps')}{' '}</span>
                          </div>

                          <ul className="space-y-1.5 min-w-0">
                            {msg.chainSteps.map((cStep) => {
                              const targetView = cStep.entity?.navigateTarget?.targetView as
                                | string
                                | undefined;
                              const chipLabel =
                                targetView === 'visual-studio'
                                  ? 'Open Visual Story'
                                  : targetView === 'studio'
                                    ? 'Open Script'
                                    : targetView === 'timeline' || targetView === 'calendar' || targetView === 'home'
                                      ? 'View on Timeline'
                                      : targetView === 'sounds' || targetView === 'sfx'
                                        ? 'Open Sounds'
                                        : targetView === 'aiboard'
                                          ? 'Open Board'
                                          : targetView
                                            ? 'Open'
                                            : '';
                              return (
                                <li
                                  key={`chain-step-${cStep.stepIndex}`}
                                  data-testid={`copilot-chain-step-${cStep.stepIndex}`}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-[#13181E]/80 border border-[#222B35]/70 px-2.5 py-2 min-w-0"
                                >
                                  <div className="flex items-start gap-2 min-w-0 flex-1">
                                    {cStep.status === 'running' ? (
                                      <Loader2 className="w-3.5 h-3.5 text-[#8b5cf6] animate-spin shrink-0 mt-0.5" />
                                    ) : cStep.status === 'failed' ? (
                                      <AlertTriangle className="w-3.5 h-3.5 text-violet-400 shrink-0 mt-0.5" />
                                    ) : (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#38B27A] shrink-0 mt-0.5" />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <div className="text-[11.5px] font-medium text-[#F3F5F7] break-words">
                                        {cStep.label}
                                      </div>
                                      {cStep.status === 'failed' && cStep.error && (
                                        <p className="text-[10.5px] text-violet-300/90 break-words mt-0.5">
                                          {cStep.error}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  {cStep.status === 'done' && cStep.entity?.navigateTarget && chipLabel && (
                                    <button
                                      type="button"
                                      data-testid={`copilot-chain-receipt-${cStep.stepIndex}`}
                                      onClick={() => {
                                        if (cStep.entity?.navigateTarget) {
                                          dispatchAgentUiCommand({
                                            command: 'navigate',
                                            ...(cStep.entity.navigateTarget as any),
                                          });
                                          if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                            onClose();
                                          }
                                        }
                                      }}
                                      className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-[28px] px-2.5 py-1 rounded-[6px] border border-[#222B35] bg-[#0B0E11] hover:border-[#8b5cf6] text-[10.5px] font-mono text-[#F3F5F7] hover:text-[#8b5cf6] transition-colors shrink-0 cursor-pointer"
                                    >
                                      <span>{chipLabel}</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </button>
                                  )}
                                </li>
                              );
                            })}
                          </ul>

                          {!msg.isStreaming && msg.undoBatchId && msg.chainSteps.length > 1 && (
                            <div className="pt-1.5 border-t border-[#222B35]/70 flex items-center justify-between gap-2 min-w-0">
                              <span className="text-[10.5px] text-zinc-400 truncate">
                                {msg.undone
                                  ? tUi('board:auto.entireChainReverted')
                                  : tUi('board:auto.reversibleChainChanges', { v1: msg.undoActionCount || msg.chainSteps.length })}
                              </span>
                              <button
                                type="button"
                                data-testid="copilot-undo-chain-btn"
                                disabled={Boolean(msg.undone) || serverUndoingBatchId === msg.undoBatchId}
                                onClick={() => void handleServerUndoBatch(msg.id, msg.undoBatchId!, false)}
                                className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[30px] px-3 py-1 rounded-md border text-[11px] font-semibold transition-colors shrink-0 ${
                                  msg.undone
                                    ? 'border-white/[0.06] bg-white/[0.02] text-zinc-500 cursor-default'
                                    : serverUndoingBatchId === msg.undoBatchId
                                      ? 'border-[#8b5cf6]/40 bg-[#8b5cf6]/10 text-[#8b5cf6] cursor-wait'
                                      : 'border-[#8b5cf6]/45 bg-[#13181E] text-[#F3F5F7] hover:border-[#8b5cf6] hover:text-[#8b5cf6] cursor-pointer'
                                }`}
                              >
                                <Undo2 className="w-3.5 h-3.5" />
                                <span>
                                  {msg.undone
                                    ? tUi('board:auto.chainUndone')
                                    : serverUndoingBatchId === msg.undoBatchId
                                      ? tUi('board:auto.undoingChain')
                                      : tUi('board:auto.undoEntireChain')}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                    {/* Follow-Up / 1-Tap Retry Chips */}
                    {msg.role === 'assistant' &&
                      !msg.isStreaming &&
                      msg.followUpChips &&
                      msg.followUpChips.length > 0 && (
                        <div
                          data-testid="copilot-follow-up-chips"
                          className="mt-2.5 flex flex-wrap gap-1.5 min-w-0"
                        >
                          {msg.followUpChips.map((chip) => (
                            <button
                              key={chip.id}
                              type="button"
                              data-testid={`copilot-follow-up-chip-${chip.id}`}
                              onClick={() => void handleSend(chip.prompt)}
                              className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[30px] px-2.5 py-1 rounded-md border border-[#8b5cf6]/40 bg-[#13181E] hover:border-[#8b5cf6] text-[#F3F5F7] text-[11px] font-medium cursor-pointer transition-colors max-w-full min-w-0"
                            >
                              <RefreshCw className="w-3 h-3 text-[#8b5cf6] shrink-0" />
                              <span className="truncate">{chip.label}</span>
                            </button>
                          ))}
                        </div>
                      )}

                    {/* Brain Action Receipts (Ecosystem Phase A) */}
                    {msg.actionsExecuted && msg.actionsExecuted.length > 0 && (
                      <AgentActionReceiptsCard
                        actions={msg.actionsExecuted}
                        onOpenReceipt={onOpenActionReceipt}
                      />
                    )}

                    {/* Phase 3: Server-Side Transactional 1-Tap Undo Bar (hidden when chain card renders Undo Entire Chain) */}
                    {msg.role === 'assistant' &&
                      !msg.isStreaming &&
                      msg.undoBatchId &&
                      !(msg.chainSteps && msg.chainSteps.length > 1) && (
                      <div
                        data-testid="copilot-server-undo-bar"
                        className="mt-2.5 pt-2 border-t border-white/[0.07] space-y-1.5 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10.5px] text-zinc-400">
                            {msg.undone
                              ? tUi('board:copilotDrawer.workspaceChangesReverted')
                              : tUi('board:copilotDrawer.reversibleActionsCount', {
                                  count: msg.undoActionCount || 1,
                                })}
                          </span>
                          <button
                            type="button"
                            data-testid="copilot-server-undo-btn"
                            disabled={Boolean(msg.undone) || serverUndoingBatchId === msg.undoBatchId}
                            onClick={() => void handleServerUndoBatch(msg.id, msg.undoBatchId!, false)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[10.5px] font-medium transition-colors shrink-0 ${
                              msg.undone
                                ? 'border-white/[0.06] bg-white/[0.02] text-zinc-500 cursor-default'
                                : serverUndoingBatchId === msg.undoBatchId
                                  ? 'border-[#8b5cf6]/40 bg-[#8b5cf6]/10 text-[#8b5cf6] cursor-wait'
                                  : 'border-white/[0.14] bg-[#0B0C0E] text-zinc-200 hover:text-white hover:border-[#8b5cf6]/60 cursor-pointer'
                            }`}
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>
                              {msg.undone
                                ? tUi('board:copilotDrawer.undone')
                                : serverUndoingBatchId === msg.undoBatchId
                                  ? tUi('board:copilotDrawer.undoing')
                                  : tUi('board:copilotDrawer.undoActionsCount', {
                                      count: msg.undoActionCount || 1,
                                    })}
                            </span>
                          </button>
                        </div>
                        {msg.undoConflictNotice && (
                          <div
                            data-testid="copilot-server-undo-conflict"
                            className="px-2.5 py-1.5 rounded-md border border-violet-500/35 bg-violet-500/10 text-[11px] text-violet-200"
                          >
                            {msg.undoConflictNotice}
                          </div>
                        )}
                        {undoErrorByMsgId[msg.id] && (
                          <div
                            role="alert"
                            data-testid="copilot-server-undo-error"
                            className="px-2.5 py-1.5 rounded-md border border-red-500/35 bg-red-500/10 text-[11px] text-red-200"
                          >
                            {undoErrorByMsgId[msg.id]}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Executed Actions Badges (Monochrome) */}
                    {msg.executedActions && msg.executedActions.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-white/[0.07] space-y-1.5 min-w-0">
                        <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">{tUi('board:copilotDrawer.workspaceActions')}{msg.executedActions.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5 min-w-0">
                          {msg.executedActions.map((act) => (
                            <span
                              key={act.id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#0B0C0E] text-zinc-300 text-[11px] max-w-full"
                            >
                              <Check className="w-3 h-3 text-[#8b5cf6] shrink-0" />
                              <span className="truncate">
                                {formatExecutedActionType(act.type)}: {act.title}
                                {act.targetDateKey || act.scheduledDateKey
                                  ? ` → ${act.targetDateKey || act.scheduledDateKey}`
                                  : ''}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Verified High-Relevance Playable Videos (Omitted cleanly if < 2 pass relevance gate) */}
                    {showPlayableVideos && msg.discoveredVideos && (
                      <div
                        data-testid="copilot-live-playable-videos"
                        className="mt-3 pt-2.5 border-t border-white/[0.07] space-y-2 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 truncate">{tUi('board:copilotDrawer.livePlayableVideos')}{msg.discoveredVideos.length})
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {onSaveToVault && (
                              <button
                                type="button"
                                onClick={() =>
                                  msg.discoveredVideos?.forEach((v) => handleSaveVideoToVault(v))
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-white/[0.10] bg-[#0B0C0E] hover:border-white/[0.22] text-zinc-300 hover:text-white text-[10px] font-medium cursor-pointer transition-colors"
                              >
                                <Archive className="w-2.5 h-2.5" />{tUi('board:copilotDrawer.saveAll')}{' '}</button>
                            )}
                            {onSendVideoToInspiration && (
                              <button
                                type="button"
                                onClick={() => {
                                  const first = msg.discoveredVideos?.[0];
                                  if (first) onSendVideoToInspiration(first);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#8b5cf6] text-[#0B0C0E] text-[10px] font-semibold hover:opacity-90 cursor-pointer transition-opacity"
                              >
                                <Plus className="w-2.5 h-2.5" />{tUi('board:copilotDrawer.board')}{' '}</button>
                            )}
                          </div>
                        </div>
                        <div className="space-y-1.5 min-w-0">
                          {msg.discoveredVideos.map((vid) => {
                            const isSaved = Boolean(savedVaultIds[vid.id]);
                            const platLabel =
                              vid.platform === 'instagram'
                                ? 'IG REEL'
                                : vid.platform === 'tiktok'
                                  ? 'TIKTOK'
                                  : 'YT SHORT';
                            const metricStr = formatMonochromeVideoMetrics({
                              viewsLabel: vid.viewsLabel,
                              durationLabel: vid.durationLabel,
                            });
                            return (
                              <div
                                key={vid.id}
                                className="flex items-center gap-2.5 p-2 rounded-lg border border-white/[0.08] bg-[#0B0C0E] min-w-0"
                              >
                                {vid.thumbnailUrl && (
                                  <img
                                    src={vid.thumbnailUrl}
                                    alt={vid.title}
                                    referrerPolicy="no-referrer"
                                    className="w-11 h-14 rounded object-cover shrink-0 border border-white/[0.06]"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-medium text-[#F3F4F6] line-clamp-1">
                                    {vid.title}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-zinc-400 truncate mt-0.5">
                                    <span className="shrink-0 text-zinc-500">{platLabel}</span>
                                    <span className="truncate">{vid.creatorHandle}</span>
                                    {metricStr && (
                                      <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-300 shrink-0 tabular-nums">
                                        {metricStr}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2.5 mt-1.5">
                                    {onSaveToVault && (
                                      <button
                                        type="button"
                                        onClick={() => handleSaveVideoToVault(vid)}
                                        className={`inline-flex items-center gap-1 text-[10.5px] font-medium cursor-pointer transition-colors ${
                                          isSaved
                                            ? 'text-[#8b5cf6]'
                                            : 'text-zinc-400 hover:text-zinc-100'
                                        }`}
                                      >
                                        {isSaved ? (
                                          <>
                                            <Check className="w-2.5 h-2.5" />{tUi('board:copilotDrawer.saved')}{' '}</>
                                        ) : (
                                          <>
                                            <BookmarkPlus className="w-2.5 h-2.5" />{tUi('board:copilotDrawer.vault')}{' '}</>
                                        )}
                                      </button>
                                    )}
                                    {onSendVideoToInspiration && (
                                      <button
                                        type="button"
                                        onClick={() => onSendVideoToInspiration(vid)}
                                        className="text-[10.5px] font-medium text-zinc-300 hover:text-[#8b5cf6] cursor-pointer transition-colors"
                                      >{tUi('board:copilotDrawer.sendToBoard')}{' '}</button>
                                    )}
                                    <a
                                      href={vid.sourceUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 text-[10.5px] text-zinc-400 hover:text-zinc-100 transition-colors"
                                    >
                                      <Play className="w-2.5 h-2.5" />{tUi('board:copilotDrawer.watch')}{' '}<ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 1-Tap Save to Creator DNA pill when user shares business/offer details while DNA has missing fields */}
                  {msg.role === 'user' &&
                    onSaveChatDetailsToCreatorDna &&
                    detectBusinessDetailsInUserMessage(msg.text, missingBusinessFields) && (
                      <div className="mt-1 flex items-center justify-end">
                        <button
                          type="button"
                          data-testid={`save-chat-to-dna-btn-${msg.id}`}
                          disabled={Boolean(savedDnaMsgIds[msg.id])}
                          onClick={() => {
                            onSaveChatDetailsToCreatorDna(msg.text);
                            setSavedDnaMsgIds((prev) => ({ ...prev, [msg.id]: true }));
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[10.5px] font-medium transition-colors cursor-pointer ${
                            savedDnaMsgIds[msg.id]
                              ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300 cursor-default'
                              : 'border-[#8b5cf6]/40 bg-[#8b5cf6]/10 hover:bg-[#8b5cf6]/18 text-[#8b5cf6]'
                          }`}
                        >
                          {savedDnaMsgIds[msg.id] ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>{tUi('board:copilotDrawer.savedToCreatorDna')}</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3 h-3" />
                              <span>{tUi('board:copilotDrawer.saveToCreatorDna')}</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                  {/* Sleek Uniform Monochrome Footer Action Bar (strictly hidden on errors, empty, stopped, brainstorm briefs, or fallback-only replies) */}
                  {msg.role === 'assistant' &&
                    !msg.isStreaming &&
                    !msg.brainstormBrief &&
                    msgActionVisibility.showFooterActions && (
                    <div
                      data-testid="copilot-message-footer-actions"
                      className="mt-1.5 flex flex-wrap items-center gap-1.5 min-w-0 max-w-full"
                    >
                      {onSaveToVault && (
                        <button
                          type="button"
                          onClick={() => handleSaveReplyToVault(msg)}
                          className={`px-2 py-0.5 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                            savedVaultIds[msg.id]
                              ? 'border-[#8b5cf6]/40 bg-[#8b5cf6]/10 text-[#8b5cf6]'
                              : 'border-white/[0.08] bg-[#121417] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.16]'
                          }`}
                        >
                          {savedVaultIds[msg.id] ? tUi('board:auto.savedToVault') : tUi('board:chatNode.saveToVault')}
                        </button>
                      )}
                      {onDropReplyToBoard && (
                        <button
                          type="button"
                          data-testid="copilot-drop-on-board-btn"
                          onClick={() =>
                            onDropReplyToBoard(
                              msg.text.split('\n')[0].replace(/[*#]/g, '').slice(0, 72) || 'YouTuMax AI Agent Note',
                              msg.text
                            )
                          }
                          className="px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#121417] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.16] text-[10.5px] font-medium cursor-pointer transition-colors"
                        >{tUi('board:copilotDrawer.dropOnBoard')}{' '}</button>
                      )}
                      {onCreateIdeaNoteFromCopilot && (
                        <button
                          type="button"
                          onClick={() =>
                            onCreateIdeaNoteFromCopilot(
                              msg.text.split('\n')[0].replace(/[*#]/g, '').slice(0, 72) || 'AI Agent Idea',
                              msg.text
                            )
                          }
                          className="px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#121417] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.16] text-[10.5px] font-medium cursor-pointer transition-colors"
                        >{tUi('board:copilotDrawer.saveNote')}{' '}</button>
                      )}
                      {onCreateScriptFromCopilot &&
                        !msg.suppressActionCards &&
                        !(msg.proposedPreferences && msg.proposedPreferences.length > 0) &&
                        (() => {
                          const isMeta = isMetaConfirmationMessage(msg.text);
                          const resolved = resolveScriptSourceFromMessages({
                            messages,
                            clickedMessageId: msg.id,
                            clickedMessageText: msg.text,
                            fallbackTitle: activeProjectContext?.title || 'AI Agent Script',
                          });
                          if (isMeta && !resolved.sourceText.trim()) return null;
                          if (
                            !msg.structuredScript &&
                            !isLikelyScriptDraftReply(resolved.sourceText) &&
                            !extractDraftableScriptFromReply(resolved.sourceText)
                          ) {
                            return null;
                          }
                          const baseTyped =
                            msg.structuredScript ||
                            extractTypedScriptFromAssistantText({
                              text: resolved.sourceText,
                              titleHint: resolved.titleHint,
                            });
                          if (!validateStructuredScriptImport(baseTyped).valid) return null;
                          const chosenFormat: AgentScriptFormat =
                            messageFormatOverrides[msg.id] || baseTyped.format;
                          const losslessPayload: TypedAgentScriptPayload = {
                            ...baseTyped,
                            format: chosenFormat,
                          };
                          return (
                            <button
                              type="button"
                              data-testid={`copilot-msg-to-script-${msg.id}`}
                              onClick={() =>
                                void Promise.resolve(
                                  onCreateScriptFromCopilot(
                                    losslessPayload.title || resolved.titleHint,
                                    resolved.sourceText,
                                    {
                                      conversationContext: resolved.conversationContext,
                                      typedScript: losslessPayload,
                                      productionFormat:
                                        mapAgentFormatToProductionFormat(chosenFormat),
                                    }
                                  )
                                )
                              }
                              className="px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#121417] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.16] text-[10.5px] font-medium cursor-pointer transition-colors"
                            >
                              {isMeta ? tUi('board:auto.reSendToScript') : tUi('board:copilotDrawer.exportToScriptStudio')}
                            </button>
                          );
                        })()}
                      {onCreateCarouselFromCopilot &&
                        !msg.suppressActionCards &&
                        !(msg.proposedPreferences && msg.proposedPreferences.length > 0) &&
                        Boolean(
                          msg.structuredScript ||
                            isLikelyScriptDraftReply(msg.text) ||
                            extractDraftableScriptFromReply(msg.text)
                        ) && (
                        <button
                          type="button"
                          onClick={() =>
                            onCreateCarouselFromCopilot(
                              msg.text.split('\n')[0].replace(/[*#]/g, '').slice(0, 72) || 'AI Agent Carousel',
                              msg.text
                            )
                          }
                          className="px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#121417] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.16] text-[10.5px] font-medium cursor-pointer transition-colors"
                        >{tUi('board:copilotDrawer.toCarousel')}{' '}</button>
                      )}
                      {onCreateStudioPostFromCopilot && (
                        <button
                          type="button"
                          onClick={() =>
                            onCreateStudioPostFromCopilot(
                              msg.text.split('\n')[0].replace(/[*#]/g, '').slice(0, 72) || 'AI Agent Studio Post',
                              msg.text
                            )
                          }
                          className="px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#121417] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.16] text-[10.5px] font-medium cursor-pointer transition-colors"
                        >{tUi('board:copilotDrawer.toStudio')}{' '}</button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
          >
            {errorMsg}
          </div>
        )}
      </div>

      {/* Bottom Composer with Live Attached Context Chip, / Slash Prompts & Image Upload */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSlashDrawerOpen(false);
          setContextPopoverOpen(false);
          setSettingsPopoverOpen(false);
          void handleSend();
        }}
        className={`relative px-3 pt-2.5 border-t border-white/[0.08] bg-[#0B0E11] space-y-2 shrink-0 ${
          isSheetMode ? '' : 'pb-3'
        }`}
        style={
          isSheetMode
            ? { paddingBottom: 'max(12px, env(safe-area-inset-bottom, 0px))' }
            : undefined
        }
      >
        {/* @ Workspace Asset Autocomplete Popover */}
        {showMentionPopup && (
          <AgentMentionPopover
            query={activeAtTrigger?.query || ''}
            activeType={atTypeFilter}
            onChangeType={(nextType) => {
              setAtTypeFilter(nextType);
              setMentionHighlightIdx(0);
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
            matches={mergedAtMatches}
            isLoading={isSearchingAt}
            highlightIndex={mentionHighlightIdx}
            linkedAssets={linkedAssets}
            onHoverIndex={setMentionHighlightIdx}
            onSelectMatch={handleSelectAtMatch}
          />
        )}

        {/* / Prompts, Modes, Contextual Ideas & Actions Popover */}
        {showSlashPopup && (
          <div
            data-testid="mr-copilot-slash-menu"
            className={`absolute left-3 right-3 bottom-full mb-2 max-h-[60dvh] flex flex-col rounded-xl border border-white/[0.12] bg-[#13181E] shadow-[0_20px_50px_rgba(0,0,0,0.75)] overflow-hidden ${LAYER_CLASS.DROPDOWN_POPOVER}`}
          >
            <div className="px-3 py-2 border-b border-white/[0.08] bg-[#0B0E11]/80 flex items-center justify-between gap-2 shrink-0">
              {isSlashTyping ? (
                <span className="text-[11px] font-mono font-semibold text-[#8b5cf6] flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5" />{tUi('board:copilotDrawer.slashPrompts')}{filteredSlashPrompts.length})
                </span>
              ) : (
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'actions', label: 'Modes' },
                      { id: 'ideas', label: 'Ideas' },
                      { id: 'prompts', label: `/Prompts (${filteredSlashPrompts.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSlashPopoverTab(t.id)}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        effectiveSlashTab === t.id
                          ? 'bg-[#8b5cf6]/18 text-[#8b5cf6]'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-1.5 shrink-0">
                {effectiveSlashTab === 'ideas' && (
                  <button
                    type="button"
                    data-testid="mr-copilot-refresh-suggestions-btn"
                    onClick={handleRefreshIdeasTab}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-white/[0.10] bg-[#13181E] text-[10.5px] font-medium text-zinc-200 hover:text-white cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />{tUi('board:copilotDrawer.refresh')}{' '}</button>
                )}
                {effectiveSlashTab === 'prompts' && onSaveCustomPrompt && (
                  <button
                    type="button"
                    data-testid="mr-copilot-new-prompt-btn"
                    onClick={() => setNewPromptOpen((v) => !v)}
                    className="px-2 py-1 rounded-md border border-[#8b5cf6]/45 text-[10.5px] font-semibold text-[#8b5cf6] hover:bg-[#8b5cf6]/10 cursor-pointer inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />{tUi('board:copilotDrawer.new')}{' '}</button>
                )}
                <button
                  type="button"
                  aria-label={tUi('board:copilotDrawer.closePromptsAndActionsMenu')}
                  onClick={() => {
                    setSlashDrawerOpen(false);
                    setNewPromptOpen(false);
                    if (isSlashTyping) setDraft('');
                  }}
                  className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {effectiveSlashTab === 'actions' && (
              <div className="p-3 space-y-3 overflow-y-auto">
                <div className="space-y-1.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">{tUi('board:copilotDrawer.quickModes')}{' '}</div>
                  <div
                    data-testid="copilot-quick-modes"
                    className="flex flex-wrap gap-1.5"
                    role="group"
                    aria-label={tUi('board:copilotDrawer.aiAgentQuickModes')}
                  >
                    {localizedQuickModes.map((m) => {
                      const isActive = quickMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          data-testid={`copilot-mode-${m.id}`}
                          aria-pressed={isActive}
                          title={m.description}
                          onClick={() => {
                            const nextMode = isActive ? 'general' : m.id;
                            setQuickMode(nextMode);
                            if (nextMode === 'hook-rewrite') setFocusPreset('hook-specialist');
                            else if (nextMode === 'strategy') setFocusPreset('deep-strategist');
                            else setFocusPreset('poppy-balanced');
                            setSlashDrawerOpen(false);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#8b5cf6] text-[#0B0E11] border-[#8b5cf6] font-semibold'
                              : 'bg-[#0B0E11] text-zinc-200 border-white/[0.10] hover:border-white/[0.22]'
                          }`}
                        >
                          {m.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
                  <button
                    type="button"
                    data-testid="ai-agent-brainstorm-toggle"
                    aria-pressed={brainstormMode}
                    onClick={() => {
                      setBrainstormMode((prev) => !prev);
                      setSlashDrawerOpen(false);
                    }}
                    className={`w-full min-h-[38px] px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      brainstormMode
                        ? 'border-[#8b5cf6]/60 bg-[#8b5cf6]/12 text-[#8b5cf6]'
                        : 'border-white/[0.08] bg-[#0B0E11] text-zinc-200 hover:border-white/[0.20]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{tUi('board:copilotDrawer.brainstormModeStrategyBrief')}</span>
                    </span>
                    <span className="font-mono text-[10px] uppercase">
                      {brainstormMode ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  {activeProjectContext?.hasPopulatedScript && contextScope !== 'discovery' && (
                    <button
                      type="button"
                      data-testid="copilot-audit-open-script-btn"
                      disabled={isSending}
                      onClick={() => {
                        setSlashDrawerOpen(false);
                        setQuickMode('director-audit');
                        setContextScope('workspace');
                        void handleSend(
                          'Audit my currently open script beat by beat and tell me where viewers might drop off and how to fix each beat.',
                          'director-audit'
                        );
                      }}
                      className="w-full min-h-[38px] px-3 py-2 rounded-lg border border-white/[0.08] bg-[#0B0E11] hover:border-[#8b5cf6]/50 text-xs font-medium text-zinc-100 flex items-center justify-between gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Film className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" />
                        <span className="truncate">{tUi('board:copilotDrawer.auditScript')}{' '}{activeProjectContext.title}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-zinc-400 shrink-0">{tUi('board:copilotDrawer.run')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {effectiveSlashTab === 'ideas' && (
              <div className="p-2.5 space-y-1.5 overflow-y-auto">
                {suggestions.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    data-testid={`mr-copilot-suggestion-${card.id}`}
                    onClick={() => {
                      setSlashDrawerOpen(false);
                      void handleSend(card.prompt);
                    }}
                    className="w-full text-left rounded-lg border border-white/[0.08] bg-[#0B0E11] hover:border-[#8b5cf6]/50 px-3 py-2 flex items-start gap-2.5 transition-colors cursor-pointer"
                  >
                    <div className="w-6 h-6 rounded-md flex items-center justify-center bg-white/[0.05] text-[#8b5cf6] shrink-0 mt-0.5">
                      {renderCardIcon(card.iconKey)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#F3F5F7] line-clamp-1">
                        {card.title}
                      </div>
                      <div className="text-[11px] text-zinc-400 line-clamp-1">{card.subtitle}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {effectiveSlashTab === 'prompts' && (
              <>
                {newPromptOpen && onSaveCustomPrompt && (
                  <div className="p-2.5 border-b border-white/[0.08] space-y-1.5 bg-[#0B0E11]/80 shrink-0">
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        value={newPromptCommand}
                        onChange={(e) =>
                          setNewPromptCommand(
                            e.target.value.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase()
                          )
                        }
                        placeholder={tUi('board:copilotDrawer.commandEGColdOpen')}
                        data-testid="mr-copilot-new-prompt-cmd"
                        className="px-2 py-1.5 rounded border border-white/[0.10] bg-[#13181E] text-xs text-zinc-100 focus:outline-none focus:border-[#8b5cf6]"
                      />
                      <input
                        value={newPromptLabel}
                        onChange={(e) => setNewPromptLabel(e.target.value)}
                        placeholder={tUi('board:copilotDrawer.shortLabel')}
                        data-testid="mr-copilot-new-prompt-label"
                        className="px-2 py-1.5 rounded border border-white/[0.10] bg-[#13181E] text-xs text-zinc-100 focus:outline-none focus:border-[#8b5cf6]"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={newPromptText}
                      onChange={(e) => {
                        setNewPromptText(e.target.value);
                        e.currentTarget.style.height = 'auto';
                        const { heightPx, overflowY } = computeAutoResizeHeight({
                          scrollHeight: e.currentTarget.scrollHeight,
                          minHeight: 48,
                          maxHeight: 160,
                        });
                        e.currentTarget.style.height = `${heightPx}px`;
                        e.currentTarget.style.overflowY = overflowY;
                      }}
                      placeholder={tUi('board:copilotDrawer.writeYourReusableAiPromptTemplate')}
                      data-testid="mr-copilot-new-prompt-text"
                      className="w-full px-2 py-1.5 rounded border border-white/[0.10] bg-[#13181E] text-xs text-zinc-100 focus:outline-none focus:border-[#8b5cf6] resize-none whitespace-pre-wrap break-words overflow-x-hidden"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setNewPromptOpen(false)}
                        className="px-2.5 py-1 rounded text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                      >{tUi('board:copilotDrawer.cancel')}{' '}</button>
                      <button
                        type="button"
                        data-testid="mr-copilot-save-prompt-btn"
                        disabled={!newPromptCommand.trim() || !newPromptText.trim()}
                        onClick={() => {
                          const cleanCmd = newPromptCommand.trim().replace(/^\/+/, '') || 'custom';
                          const created: SlashPromptItem = {
                            id: `custom-${Date.now()}`,
                            command: cleanCmd,
                            label: newPromptLabel.trim() || cleanCmd,
                            description: newPromptText.trim().slice(0, 64),
                            category: 'Strategy',
                            promptText: newPromptText.trim(),
                            toolMode: 'chat',
                            isCustom: true,
                          };
                          onSaveCustomPrompt(created);
                          setDraft(created.promptText);
                          setNewPromptOpen(false);
                          setSlashDrawerOpen(false);
                          setNewPromptCommand('');
                          setNewPromptLabel('');
                          setNewPromptText('');
                          requestAnimationFrame(() => inputRef.current?.focus());
                        }}
                        className="px-2.5 py-1 rounded text-[11px] font-semibold bg-[#8b5cf6] text-[#0B0E11] disabled:opacity-40 cursor-pointer"
                      >{tUi('board:copilotDrawer.savePrompt')}{' '}</button>
                    </div>
                  </div>
                )}

                <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
                  {filteredSlashPrompts.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-zinc-400">{tUi('board:copilotDrawer.noMatchingPromptsClick')}{' '}<strong>{tUi('board:copilotDrawer.new')}</strong>{' '}{tUi('board:copilotDrawer.aboveToCreateOne')}{' '}</div>
                  ) : (
                    filteredSlashPrompts.map((p, idx) => {
                      const active = idx === slashHighlightIdx;
                      return (
                        <div
                          key={p.id}
                          onClick={() => {
                            setDraft(p.promptText);
                            setSlashDrawerOpen(false);
                            requestAnimationFrame(() => inputRef.current?.focus());
                          }}
                          className={`px-3 py-2 flex items-start justify-between gap-2 cursor-pointer transition-colors ${
                            active ? 'bg-[#8b5cf6]/12' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] font-bold text-[#8b5cf6]">
                                /{p.command.replace(/^\/+/, '')}
                              </span>
                              <span className="text-xs font-semibold text-zinc-100 truncate">
                                {p.label}
                              </span>
                              {p.isCustom && (
                                <span className="px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[9px] font-mono">{tUi('board:copilotDrawer.custom')}{' '}</span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-400 line-clamp-1">
                              {p.description}
                            </div>
                          </div>
                          {p.isCustom && onDeleteCustomPrompt && (
                            <button
                              type="button"
                              aria-label={tUi('board:auto.deleteCustomPrompt', { v1: p.command })}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteCustomPrompt(p.id);
                              }}
                              className="p-1 text-zinc-400 hover:text-rose-400 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* @ Context, Board Scope & Wiring Popover */}
        {contextPopoverOpen && (
          <div
            ref={contextPopoverRef}
            data-testid="agent-context-popover"
            role="dialog"
            aria-label={tUi('board:copilotDrawer.contextAndBoardWiring')}
            className={`absolute left-3 right-3 bottom-full mb-2 max-h-[60dvh] overflow-y-auto rounded-xl border border-white/[0.12] bg-[#13181E] shadow-[0_20px_50px_rgba(0,0,0,0.75)] p-3 space-y-3 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.07]">
              <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">{tUi('board:copilotDrawer.contextWiring')}{' '}</span>
              <button
                type="button"
                aria-label={tUi('board:copilotDrawer.closeContextPopover')}
                onClick={() => setContextPopoverOpen(false)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              data-testid="mr-copilot-tag-workspace-asset-btn"
              onClick={() => {
                setContextPopoverOpen(false);
                setSlashDrawerOpen(false);
                setAtDismissedStartIdx(null);
                setAtTypeFilter('all');
                setMentionHighlightIdx(0);
                const needsSpace = draft.length > 0 && !/\s$/.test(draft);
                const next = `${draft}${needsSpace ? ' ' : ''}@`;
                setDraft(next);
                setCaretPos(next.length);
                requestAnimationFrame(() => {
                  inputRef.current?.focus();
                  inputRef.current?.setSelectionRange(next.length, next.length);
                });
              }}
              className="w-full min-h-[38px] px-3 py-2 rounded-lg border border-[#8b5cf6]/35 bg-[#123138]/60 hover:bg-[#123138] text-xs font-medium text-[#F3F5F7] flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span>{tUi('board:auto.tagWorkspaceAssetReelsScripts')}</span>
              <span className="font-mono text-[10px] text-[#8b5cf6]">@</span>
            </button>

            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">{tUi('board:copilotDrawer.boardContextScope')}{' '}</div>
              <div
                data-testid="copilot-scope-selector"
                role="group"
                aria-label={tUi('board:copilotDrawer.boardContextScope2')}
                className="grid grid-cols-3 gap-1.5"
              >
                <button
                  type="button"
                  data-testid="copilot-scope-chat_only"
                  aria-pressed={effectiveBoardScope === 'chat_only'}
                  onClick={() => {
                    setBoardScopeManualOverride('chat_only');
                    setContextScope('auto');
                  }}
                  className={`min-h-[36px] px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    effectiveBoardScope === 'chat_only'
                      ? 'bg-[#8b5cf6]/20 text-[#8b5cf6] border-[#8b5cf6]/50'
                      : 'bg-[#0B0E11] text-zinc-300 border-white/[0.08] hover:border-white/[0.18]'
                  }`}
                >{tUi('board:copilotDrawer.chatOnly')}{' '}</button>
                <button
                  type="button"
                  data-testid="copilot-scope-selected"
                  aria-pressed={effectiveBoardScope === 'selected'}
                  disabled={selectedBoardCards.length === 0}
                  onClick={() => {
                    setBoardScopeManualOverride('selected');
                    setContextScope('workspace');
                  }}
                  className={`min-h-[36px] px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                    effectiveBoardScope === 'selected'
                      ? 'bg-[#123138] text-[#38B27A] border-[#38B27A]/50'
                      : selectedBoardCards.length === 0
                        ? 'bg-[#0B0E11]/50 text-zinc-600 border-white/[0.05] cursor-not-allowed'
                        : 'bg-[#0B0E11] text-zinc-300 border-white/[0.08] hover:border-white/[0.18] cursor-pointer'
                  }`}
                >{tUi('board:copilotDrawer.selected')}{selectedBoardCards.length})
                </button>
                <button
                  type="button"
                  data-testid="copilot-scope-entire_board"
                  aria-pressed={effectiveBoardScope === 'entire_board'}
                  onClick={() => {
                    setBoardScopeManualOverride('entire_board');
                    setContextScope('workspace');
                  }}
                  className={`min-h-[36px] px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    effectiveBoardScope === 'entire_board'
                      ? 'bg-white/[0.12] text-white border-white/[0.24]'
                      : 'bg-[#0B0E11] text-zinc-300 border-white/[0.08] hover:border-white/[0.18]'
                  }`}
                >{tUi('board:copilotDrawer.entireBoard')}{' '}</button>
              </div>
            </div>

            {quickCommands.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
                <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">{tUi('board:copilotDrawer.boardWorkspaceActions')}{' '}</div>
                <div className="flex flex-wrap gap-1.5">
                  {quickCommands.map((qc) => (
                    <button
                      key={qc.id}
                      type="button"
                      data-testid={qc.testId}
                      onClick={() => {
                        setContextPopoverOpen(false);
                        void handleSend(qc.prompt);
                      }}
                      className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-[#0B0E11] text-zinc-200 hover:text-white hover:border-[#8b5cf6]/50 text-[11px] font-medium cursor-pointer transition-colors"
                    >
                      {qc.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Slim Attached Context Row (Rendered ONLY when items/modes/scopes are active) */}
        {hasAnyAttachedContext && (
          <div className="space-y-1 min-w-0">
            <LinkedContextTray assets={linkedAssets} />

            {(hasActiveOpenScriptDoc ||
              attachmentImageDataUrl ||
              approvedBrief ||
              (selectedContext && !selectedContextIsAlreadyLinked) ||
              effectiveBoardScope !== 'chat_only' ||
              brainstormMode ||
              activeQuickModeMeta) && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 min-w-0">
                {hasActiveOpenScriptDoc && activeProjectContext && (
                  <span
                    data-testid="active-script-context-chip"
                    data-active-script-id={activeProjectContext.id}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[6px] bg-[#191a1f] border border-white/[0.14] text-[11px] text-[#f7f8f8] shrink-0 max-w-[260px]"
                    title={activeProjectContext.summaryLine}
                  >
                    <FileText className="w-3 h-3 text-[#38bdf8] shrink-0" aria-hidden="true" />
                    <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#8a8f98] shrink-0">
                      {tUi('studio:auto.activeScript')}
                    </span>
                    <span className="truncate font-medium">{activeProjectContext.title}</span>
                  </span>
                )}

                {selectedContext && !selectedContextIsAlreadyLinked && (
                  <span
                    data-testid="mr-copilot-context-chip"
                    className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-[6px] bg-[#123138] border border-[#1D4D57] text-[11px] text-[#F3F5F7] shrink-0 max-w-[220px]"
                  >
                    <Film className="w-3 h-3 text-[#8b5cf6] shrink-0" />
                    <span className="truncate font-medium">{selectedContext.title}</span>
                    <button
                      type="button"
                      aria-label={tUi('board:copilotDrawer.clearSelectedContext')}
                      onClick={onClearSelectedContext}
                      className="p-0.5 rounded hover:bg-[#0B0E11]/60 text-[#8D99A6] hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}

                {attachmentImageDataUrl && (
                  <span className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-0.5 rounded-[6px] border border-[#8b5cf6]/45 bg-[#8b5cf6]/12 text-[11px] text-[#F3F5F7] shrink-0">
                    <img
                      src={attachmentImageDataUrl}
                      alt={tUi('board:copilotDrawer.attachedPreview')}
                      className="w-5 h-5 rounded object-cover"
                    />
                    <span className="font-mono text-[10px] text-[#8b5cf6]">{tUi('board:copilotDrawer.img')}</span>
                    <button
                      type="button"
                      aria-label={tUi('board:copilotDrawer.removeAttachedImage')}
                      onClick={() => setAttachmentImageDataUrl(null)}
                      className="p-0.5 text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}

                {approvedBrief && (
                  <span
                    data-testid="ai-agent-approved-brief-chip"
                    className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-[6px] border border-[#38B27A]/40 bg-[#123138]/70 text-[11px] text-[#CBD5E1] shrink-0 max-w-[220px]"
                  >
                    <span className="font-mono text-[9.5px] uppercase text-[#38B27A] shrink-0">{tUi('board:copilotDrawer.brief')}{' '}</span>
                    <span className="truncate">
                      {getLocalizedAgentScriptFormatMeta(approvedBrief.deliveryFormat, tUi).shortLabel}
                    </span>
                    <button
                      type="button"
                      aria-label={tUi('board:copilotDrawer.clearLockedStrategyBrief')}
                      onClick={() => setApprovedBrief(null)}
                      className="p-0.5 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}

                {effectiveBoardScope !== 'chat_only' && (
                  <button
                    type="button"
                    onClick={() => setContextPopoverOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border border-white/[0.12] bg-[#13181E] text-[10.5px] font-mono text-zinc-200 hover:border-[#8b5cf6]/50 shrink-0 cursor-pointer"
                  >
                    {effectiveBoardScope === 'selected'
                      ? tUi('board:auto.board', { v1: selectedBoardCards.length })
                      : tUi('board:auto.entireBoard', { v1: allBoardCards.length })}
                  </button>
                )}

                {brainstormMode && (
                  <span className="inline-flex items-center gap-1 pl-2 pr-1 py-1 rounded-[6px] border border-[#8b5cf6]/45 bg-[#8b5cf6]/12 text-[10.5px] font-mono text-[#8b5cf6] shrink-0">{tUi('board:copilotDrawer.brainstorm')}{' '}<button
                      type="button"
                      aria-label={tUi('board:copilotDrawer.turnOffBrainstormMode')}
                      onClick={() => setBrainstormMode(false)}
                      className="p-0.5 hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}

                {activeQuickModeMeta && (
                  <span className="inline-flex items-center gap-1 pl-2 pr-1 py-1 rounded-[6px] border border-[#8b5cf6]/40 bg-[#13181E] text-[10.5px] font-medium text-[#8b5cf6] shrink-0">
                    {activeQuickModeMeta.shortLabel}
                    <button
                      type="button"
                      aria-label={tUi('board:auto.clearMode', { v1: activeQuickModeMeta.shortLabel })}
                      onClick={() => {
                        setQuickMode('general');
                        setFocusPreset('poppy-balanced');
                      }}
                      className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Single Clean Composer Box */}
        <div
          className={`rounded-xl border px-3 py-2 bg-[#111215] space-y-2 min-w-0 ${
            isListeningVoice ? 'border-red-500/60' : 'border-white/[0.09] focus-within:border-[#7c3aed]/60'
          }`}
        >
          <AutoResizeTextarea
            ref={inputRef}
            rows={isDesktopViewport ? 1 : 2}
            minHeight={isDesktopViewport ? 36 : 54}
            maxHeight={220}
            data-testid="mr-copilot-input"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setCaretPos(e.target.selectionStart ?? e.target.value.length);
              setSlashHighlightIdx(0);
              setMentionHighlightIdx(0);
            }}
            onSelect={(e) => {
              const target = e.target as HTMLTextAreaElement;
              setCaretPos(target.selectionStart ?? draft.length);
            }}
            onKeyDown={(e) => {
              if (showMentionPopup) {
                const listLen = mergedAtMatches.length;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  if (listLen > 0) {
                    setMentionHighlightIdx((i) => (i + 1) % listLen);
                  }
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (listLen > 0) {
                    setMentionHighlightIdx((i) => (i - 1 + listLen) % listLen);
                  }
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault();
                  if (listLen > 0) {
                    const picked = mergedAtMatches[mentionHighlightIdx % listLen];
                    if (picked) {
                      handleSelectAtMatch(picked);
                    }
                  }
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (activeAtTrigger) {
                    setAtDismissedStartIdx(activeAtTrigger.startIndex);
                  }
                  return;
                }
              }
              if (showSlashPopup && filteredSlashPrompts.length > 0 && effectiveSlashTab === 'prompts') {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSlashHighlightIdx((i) => (i + 1) % filteredSlashPrompts.length);
                  return;
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSlashHighlightIdx(
                    (i) => (i - 1 + filteredSlashPrompts.length) % filteredSlashPrompts.length
                  );
                  return;
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setSlashDrawerOpen(false);
                  if (isSlashTyping) setDraft('');
                  return;
                } else if (e.key === 'Enter' && isSlashTyping) {
                  e.preventDefault();
                  const picked = filteredSlashPrompts[slashHighlightIdx] || filteredSlashPrompts[0];
                  if (picked) {
                    setDraft(picked.promptText);
                    setSlashDrawerOpen(false);
                  }
                  return;
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                setSlashDrawerOpen(false);
                setContextPopoverOpen(false);
                void handleSend();
              }
            }}
            placeholder={
              isListeningVoice
                ? tUi('board:auto.listeningSpeakYourCommand')
                : tUi('board:auto.askAiAgentForPrompts')
            }
            className="w-full bg-transparent text-base sm:text-sm leading-relaxed resize-none whitespace-pre-wrap break-words overflow-x-hidden focus:outline-none min-w-0 max-h-[220px] text-[#F3F5F7] placeholder:text-[#6D7A88]"
          />

          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                data-testid="mr-copilot-slash-toggle-btn"
                title={tUi('board:copilotDrawer.promptsModesIdeas')}
                aria-label={tUi('board:copilotDrawer.openPromptsAndActions')}
                aria-expanded={showSlashPopup}
                onClick={() => {
                  setSlashHighlightIdx(0);
                  setContextPopoverOpen(false);
                  setSettingsPopoverOpen(false);
                  setSlashDrawerOpen((v) => !v);
                }}
                className={`min-w-[36px] min-h-[36px] px-2 rounded-lg border font-mono text-xs font-semibold inline-flex items-center justify-center cursor-pointer transition-colors ${
                  showSlashPopup
                    ? 'border-[#8b5cf6]/60 bg-[#8b5cf6]/15 text-[#8b5cf6]'
                    : 'border-white/[0.08] bg-[#0B0E11] text-zinc-300 hover:text-white hover:border-white/[0.18]'
                }`}
              >
                /
              </button>

              <button
                type="button"
                data-testid="mr-copilot-mention-btn"
                title={tUi('board:copilotDrawer.tagContextBoardWiring')}
                aria-label={tUi('board:copilotDrawer.openContextAndBoardWiring')}
                aria-expanded={contextPopoverOpen || showMentionPopup}
                onClick={() => {
                  setSlashDrawerOpen(false);
                  setSettingsPopoverOpen(false);
                  setContextPopoverOpen((v) => !v);
                }}
                className={`min-w-[36px] min-h-[36px] px-2 rounded-lg border font-mono text-xs font-semibold inline-flex items-center justify-center cursor-pointer transition-colors ${
                  contextPopoverOpen || showMentionPopup
                    ? 'border-[#8b5cf6]/60 bg-[#123138] text-[#8b5cf6]'
                    : 'border-white/[0.08] bg-[#0B0E11] text-zinc-300 hover:text-white hover:border-white/[0.18]'
                }`}
              >
                @
              </button>

              <button
                type="button"
                title={tUi('board:copilotDrawer.attachScreenshotOrImage')}
                aria-label={tUi('board:copilotDrawer.attachImageToAiAgent')}
                onClick={() => attachInputRef.current?.click()}
                className="min-w-[36px] min-h-[36px] rounded-lg border border-white/[0.08] bg-[#0B0E11] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.18] inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <button
                type="button"
                data-testid="mr-copilot-voice-btn"
                title={
                  isListeningVoice
                    ? tUi('board:auto.listeningTapToStopDictation')
                    : tUi('board:copilotDrawer.voiceDictation')
                }
                aria-label={tUi('board:copilotDrawer.voiceDictation')}
                onClick={handleToggleVoiceCommand}
                className={`min-w-[36px] min-h-[36px] rounded-lg border inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
                  isListeningVoice
                    ? 'border-red-500/60 bg-red-500/15 text-red-300 animate-pulse'
                    : 'border-white/[0.08] bg-[#0B0E11] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.18]'
                }`}
              >
                {isListeningVoice ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                data-testid="copilot-credit-cost-hint"
                className="font-mono text-[10px] text-[#6D7A88] tabular-nums select-none whitespace-nowrap"
              >{tUi('board:copilotDrawer.n3CrTurn')}{' '}</span>
              {isSending ? (
                <button
                  type="button"
                  data-testid="copilot-composer-stop-btn"
                  onClick={handleStopGeneration}
                  aria-label={tUi('board:copilotDrawer.stopAiAgentGeneration')}
                  className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center border border-white/[0.14] bg-white/[0.08] text-zinc-100 hover:bg-white/[0.14] shrink-0 cursor-pointer transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!draft.trim() && !attachmentImageDataUrl}
                  aria-label={tUi('board:copilotDrawer.sendMessageToAiAgent')}
                  className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center bg-[#ffffff] text-[#08090a] hover:bg-[#e5e7eb] shrink-0 disabled:opacity-35 cursor-pointer transition-colors"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </form>
    </>
  );

  // Embedded mode inside 03 Studio -> AI Agent (no portal, no backdrop, no close button)
  if (!isSheetMode) {
    return (
      <div
        data-testid="mr-copilot-drawer"
        data-variant="embedded"
        aria-label={tUi('board:copilotDrawer.aiAgent')}
        className="flex flex-col h-full w-full min-h-0 bg-[#08090a] text-[#f7f8f8] overflow-hidden"
      >
        {agentInnerContent}
      </div>
    );
  }

  // Global Quick Sheet mode (portaled to document.body, single fixed geometry, keyboard-safe on iOS)
  const mobileSheetViewportStyle: React.CSSProperties | undefined =
    !isDesktopViewport && mobileVisualViewport.isKeyboardOpen && mobileVisualViewport.height
      ? {
          height: `${mobileVisualViewport.height}px`,
          top: `${mobileVisualViewport.offsetTop}px`,
        }
      : undefined;

  const sheetTree = (
    <AnimatePresence initial={false}>
      {isOpen && (
        <div
          data-modal-portal="true"
          className={
            isDesktopViewport
              ? `fixed inset-0 ${LAYER_CLASS.SIDE_DRAWER} pointer-events-none`
              : `fixed inset-0 ${LAYER_CLASS.SIDE_DRAWER}`
          }
        >
          {!isDesktopViewport && (
            <motion.div
              key="ai-agent-sheet-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={onClose}
              aria-hidden="true"
              className="fixed inset-0 bg-[#0B0E11]/70 backdrop-blur-xs"
            />
          )}
          <motion.aside
            key="ai-agent-open-drawer"
            ref={panelRef}
            data-testid="mr-copilot-drawer"
            data-variant="sheet"
            data-tour="copilot-drawer"
            role="dialog"
            aria-modal={!isDesktopViewport}
            aria-label={tUi('board:copilotDrawer.aiAgent')}
            initial={isDesktopViewport ? { x: '100%', opacity: 0 } : { y: '100%' }}
            animate={{ x: 0, y: 0, opacity: 1 }}
            exit={isDesktopViewport ? { x: '100%', opacity: 0 } : { y: '100%' }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={mobileSheetViewportStyle}
            className={
              isDesktopViewport
                ? `pointer-events-auto fixed right-4 top-[68px] bottom-4 ${LAYER_CLASS.SIDE_DRAWER} w-[420px] max-w-[calc(100vw-32px)] rounded-2xl border border-white/[0.09] bg-[#08090a]/95 backdrop-blur-xl text-[#f7f8f8] flex flex-col shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden`
                : `fixed inset-x-0 top-0 ${LAYER_CLASS.SIDE_DRAWER} w-full h-[100dvh] bg-[#08090a] text-[#f7f8f8] flex flex-col overflow-hidden`
            }
          >
            {agentInnerContent}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      {/* Optional closed-state trigger (suppressed when controlled by WorkspaceShell) */}
      <AnimatePresence initial={false}>
        {!isOpen && onOpen && !hideFloatingTrigger && (
          <motion.button
            key="ai-agent-closed-trigger"
            type="button"
            data-testid="ai-agent-edge-handle"
            aria-label={tUi('board:copilotDrawer.openAiAgent')}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.18 }}
            onClick={onOpen}
            className={`fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-4 ${LAYER_CLASS.APP_CHROME} inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-full bg-[#111215]/95 backdrop-blur-md border border-white/[0.12] hover:border-white/[0.22] text-xs font-semibold text-[#f7f8f8] shadow-[0_12px_32px_rgba(0,0,0,0.55)] cursor-pointer`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#c4b5fd]" aria-hidden="true" />
            <span>{tUi('board:copilotDrawer.aiAgent')}</span>
          </motion.button>
        )}
      </AnimatePresence>
      {typeof document !== 'undefined' ? createPortal(sheetTree, document.body) : sheetTree}
    </>
  );
};
