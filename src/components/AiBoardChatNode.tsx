import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Edit3,
  ExternalLink,
  FileCode2,
  FileText,
  Film,
  GitBranch,
  GitFork,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Link2,
  Loader2,
  Maximize2,
  Megaphone,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  PanelLeft,
  Pause,
  Play,
  Plus,
  Presentation,
  Radio,
  Repeat2,
  Settings,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import {
  AiBoard,
  AiBoardChatMessage,
  AiBoardNode,
  AiCustomSkill,
  BoardChatToolMode,
  BrandProfile,
  ChatFocusPreset,
  ChatNodeSettings,
  ChatThread,
  MindmapStructure,
  ReadyProjectPayload,
  ReferenceVideoItem,
  SlashPromptItem,
  WebCitation,
} from '../types/aiBoard';
import { ObsidianSelect, type ObsidianSelectOption } from './ObsidianSelect';
import type { ProductionFormat } from '../types/script';
import {
  ALL_PRODUCTION_FORMATS,
  PRODUCTION_FORMAT_META,
  buildReadyProjectDisplayText,
  detectProductionFormat,
} from '../utils/productionFormatUtils';
import { computeAutoResizeHeight } from '../utils/autoResizeUtils';
import { getLocalizedSlashPrompts, SLASH_PROMPTS } from '../data/aiBoardTemplates';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import {
  applyInlineTriggerSelection,
  detectInlineTrigger,
  migrateLegacyBrandText,
  resolveChatConnectedContext,
} from '../utils/aiBoardUtils';
import { aiFetch } from '../utils/aiClientUtils';
import {
  buildWorkspaceMentionCatalog,
  filterWorkspaceMentions,
  resolveMentionedWorkspaceContext,
  type WorkspaceMentionCategoryId,
  type WorkspaceMentionItem,
} from '../utils/workspaceMentionsUtils';
import { CategorizedMentionMenu } from './CategorizedMentionMenu';
import { StructuredAiMessage } from './StructuredAiMessage';
import {
  detectDoneToScriptCommand,
  isMetaConfirmationMessage,
  resolveScriptSourceFromMessages,
} from '../utils/chatToScriptUtils';
import {
  extractTypedScriptFromAssistantText,
  mapProductionFormatToAgentFormat,
  type TypedAgentScriptPayload,
} from '../utils/agentScriptPipelineUtils';
import { buildFormatFidelitySystemPrompt } from '../utils/creatorNervousSystem';
import {
  deriveBoardCardTitleFromReply,
  extractStrategyNodesFromAssistantReply,
} from '../utils/aiBoardNodeActions';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils';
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

interface AiBoardChatNodeProps {
  board: AiBoard;
  node: AiBoardNode;
  brands: BrandProfile[];
  customPrompts?: SlashPromptItem[];
  pinnedPromptIds?: string[];
  ultraEcoMode: boolean;
  isWireTargetActive: boolean;
  mobileFullScreen?: boolean;
  isFullscreen?: boolean;
  suppressComposer?: boolean;
  onFocusCopilot?: () => void;
  pendingPrompt?: { text: string; toolMode?: BoardChatToolMode; id: number } | null;
  onConsumePendingPrompt?: () => void;
  onStartDrag: (e: React.PointerEvent) => void;
  onStartResize: (e: React.PointerEvent) => void;
  onCompleteWireToChat: (chatNodeId: string) => void;
  onUpdateNode: (nodeId: string, patch: Partial<AiBoardNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onForkChat?: (chatNodeId: string) => void;
  onToggleFullscreen?: (chatNodeId: string) => void;
  onOpenApiModal?: (chatNodeId: string) => void;
  onSpawnOutputCard: (params: {
    title: string;
    content: string;
    outputFormat?: AiBoardNode['outputFormat'];
    imageDataUrl?: string;
    nearNode: AiBoardNode;
  }) => void;
  onSpawnMindmap: (mindmap: MindmapStructure, nearNode: AiBoardNode) => void;
  onSaveToVault: (params: {
    title: string;
    content: string;
    kind: 'script' | 'hook' | 'carousel' | 'note';
  }) => void;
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
  onSendToCarouselStudio: (title: string, content: string) => void;
  onOpenRepurposeWithText: (title: string, content: string) => void;
  onDropVideoOnBoard?: (video: ReferenceVideoItem) => void;
  onGeneratingStateChange?: (chatNodeId: string, generating: boolean) => void;
  customSkills?: AiCustomSkill[];
  activeSkillId?: string | null;
  onSelectSkill?: (skillId: string | null) => void;
  onOpenSkillTrainer?: () => void;
  onWireAllToChat?: (chatNodeId: string) => void;
  onTogglePauseEdge?: (edgeId: string) => void;
  onOpenTeleprompter?: (title: string, content: string) => void;
  onCreateReadyPostFromChat?: (payload: ReadyProjectPayload, sourceChatNodeId: string) => void;
  workspaceMentionCatalog?: WorkspaceMentionItem[];
  cameraGear?: string;
  activeProfileId?: string;
  activeProfileName?: string;
  activePersonalization?: CreatorPersonalization | null;
  creatorMemory?: CreatorMemoryStore | null;
  onApplyBrainPreferencesUpdate?: (
    profileId: string,
    updated: UpdatedBrainPreferencesPayload
  ) => void;
}

const FOCUS_OPTIONS: Array<{ id: ChatFocusPreset; label: string }> = [
  { id: 'poppy-balanced', label: 'Agent Balanced' },
  { id: 'hook-specialist', label: 'Hook Specialist' },
  { id: 'deep-strategist', label: 'Deep Strategist' },
  { id: 'voice-match', label: 'Strict Voice DNA' },
];

const TOOL_CHIPS: Array<{
  id: BoardChatToolMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'short-script', label: 'Short Script', icon: Film },
  { id: 'deep-research', label: 'Deep Research', icon: Globe },
  { id: 'mindmap', label: 'Mindmap', icon: GitBranch },
  { id: 'carousel', label: 'Carousel', icon: Layers },
  { id: 'youtube-script', label: 'YT Script', icon: FileText },
  { id: 'hook-pack', label: '10 Hooks', icon: Zap },
  { id: 'vsl-page', label: 'VSL Copy', icon: LayoutTemplate },
  { id: 'landing-page', label: 'Landing Page', icon: FileCode2 },
  { id: 'presentation', label: 'Presentation', icon: Presentation },
  { id: 'static-ad', label: 'Static Ad', icon: Megaphone },
  { id: 'create-image', label: 'Create Image', icon: ImageIcon },
];

const DEFAULT_SETTINGS: Required<ChatNodeSettings> = {
  autoSendRecording: true,
  showTranscriptRecording: true,
  fontSize: 'md',
  messageWidth: 'balanced',
  showThinkingPower: true,
  showTokenMeter: true,
  soundMoreHuman: true,
  watchVideoFrames: true,
};

function extractHookCandidates(text: string): string[] {
  if (!text) return [];
  const lines = text
    .split('\n')
    .map((l) => l.replace(/^[\s\-*#>\d.)]+/, '').replace(/\*\*/g, '').trim())
    .filter((l) => l.length >= 16 && l.length <= 135);
  return Array.from(new Set(lines)).slice(0, 4);
}

export const AiBoardChatNode: React.FC<AiBoardChatNodeProps> = ({
  board,
  node,
  brands,
  customPrompts = [],
  pinnedPromptIds = [],
  ultraEcoMode,
  isWireTargetActive,
  mobileFullScreen = false,
  isFullscreen = false,
  suppressComposer = false,
  onFocusCopilot,
  pendingPrompt,
  onConsumePendingPrompt,
  onStartDrag,
  onStartResize,
  onCompleteWireToChat,
  onUpdateNode,
  onDeleteNode,
  onForkChat,
  onToggleFullscreen,
  onOpenApiModal,
  onSpawnOutputCard,
  onSpawnMindmap,
  onSaveToVault,
  onSendToScriptStudio,
  onSendToCarouselStudio,
  onOpenRepurposeWithText,
  onDropVideoOnBoard,
  onGeneratingStateChange,
  customSkills = [],
  activeSkillId = null,
  onSelectSkill,
  onOpenSkillTrainer,
  onWireAllToChat,
  onTogglePauseEdge,
  onOpenTeleprompter,
  onCreateReadyPostFromChat,
  workspaceMentionCatalog,
  cameraGear,
  activeProfileId = 'profile-primary',
  activeProfileName,
  activePersonalization = null,
  creatorMemory = null,
  onApplyBrainPreferencesUpdate,
}) => {
  useRequireNamespace('board');
  const { t: tUi, language: uiLanguage } = useLanguage();
  const [draft, setDraft] = useState('');
  const [caretPos, setCaretPos] = useState(0);
  const [activeTool, setActiveTool] = useState<BoardChatToolMode>('chat');
  const [isSending, setIsSending] = useState(false);
  const [sendingToScriptMsgId, setSendingToScriptMsgId] = useState<string | null>(null);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSourcesList, setShowSourcesList] = useState(false);
  const [showThreadsSidebar, setShowThreadsSidebar] = useState(false);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [popoverIndex, setPopoverIndex] = useState(0);
  const [mentionCategory, setMentionCategory] = useState<WorkspaceMentionCategoryId | null>(null);
  const [mentionSubType, setMentionSubType] = useState<string | null>(null);
  const [attachmentImageDataUrl, setAttachmentImageDataUrl] = useState<string | null>(null);
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingThreadTitle, setEditingThreadTitle] = useState('');
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingMessageText, setEditingMessageText] = useState('');
  const [openLandingPreviewIds, setOpenLandingPreviewIds] = useState<Record<string, boolean>>({});

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const speechRecRef = useRef<{ stop?: () => void } | null>(null);

  const effectiveSkillId = node.chatSkillId !== undefined ? node.chatSkillId : activeSkillId;
  const activeSkill = useMemo(
    () => customSkills.find((s) => s.id === effectiveSkillId) || null,
    [customSkills, effectiveSkillId]
  );

  const settings: Required<ChatNodeSettings> = useMemo(
    () => ({ ...DEFAULT_SETTINGS, ...(node.chatSettings || {}) }),
    [node.chatSettings]
  );

  // Horizontal click-and-drag swiping for the Tool Selector Strip
  const toolStripRef = useRef<HTMLDivElement | null>(null);
  const toolDragRef = useRef<{
    isDown: boolean;
    pointerId: number | null;
    startX: number;
    startScrollLeft: number;
    didDrag: boolean;
  }>({ isDown: false, pointerId: null, startX: 0, startScrollLeft: 0, didDrag: false });
  const [isDraggingTools, setIsDraggingTools] = useState(false);
  const [toolScrollHints, setToolScrollHints] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: true,
  });

  const syncToolScrollHints = () => {
    const el = toolStripRef.current;
    if (!el) return;
    const nextLeft = el.scrollLeft > 4;
    const nextRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setToolScrollHints((prev) =>
      prev.left === nextLeft && prev.right === nextRight
        ? prev
        : { left: nextLeft, right: nextRight }
    );
  };

  useEffect(() => {
    syncToolScrollHints();
    const el = toolStripRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        syncToolScrollHints();
      });
    });
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [node.width, isFullscreen, mobileFullScreen]);

  const updateSettings = (patch: Partial<ChatNodeSettings>) => {
    onUpdateNode(node.id, {
      chatSettings: { ...settings, ...patch },
      updatedAt: new Date().toISOString(),
    });
  };

  // Multi-thread management syncing cleanly with node.chatMessages
  const threads: ChatThread[] = useMemo(() => {
    if (Array.isArray(node.chatThreads) && node.chatThreads.length > 0) {
      return node.chatThreads;
    }
    return [
      {
        id: 'thread-main',
        title: 'Main Strategy',
        messages: node.chatMessages || [],
        updatedAt: node.updatedAt,
      },
    ];
  }, [node.chatThreads, node.chatMessages, node.updatedAt]);

  const activeThreadId = node.activeChatThreadId || threads[0]?.id || 'thread-main';
  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];
  const activeRollingSummary = activeThread?.rollingSummary ?? node.chatRollingSummary ?? '';
  const messages = node.chatMessages && node.chatMessages.length > 0
    ? node.chatMessages
    : activeThread?.messages || [];

  const commitMessagesForActiveThread = (
    nextMsgs: AiBoardChatMessage[],
    extraPatch: Partial<AiBoardNode> = {},
    nextRollingSummary?: string
  ) => {
    const nowIso = new Date().toISOString();
    const resolvedSummaryPatch =
      typeof nextRollingSummary === 'string'
        ? { rollingSummary: nextRollingSummary }
        : {};
    const nextThreads = threads.map((t) =>
      t.id === activeThreadId
        ? { ...t, messages: nextMsgs, ...resolvedSummaryPatch, updatedAt: nowIso }
        : t
    );
    onUpdateNode(node.id, {
      chatMessages: nextMsgs,
      chatThreads: nextThreads,
      activeChatThreadId: activeThreadId,
      ...(typeof nextRollingSummary === 'string'
        ? { chatRollingSummary: nextRollingSummary }
        : {}),
      updatedAt: nowIso,
      ...extraPatch,
    });
  };

  const handleSelectThread = (threadId: string) => {
    const target = threads.find((t) => t.id === threadId);
    if (!target) return;
    onUpdateNode(node.id, {
      activeChatThreadId: target.id,
      chatMessages: target.messages || [],
      chatRollingSummary: target.rollingSummary || '',
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCreateThread = () => {
    const nowIso = new Date().toISOString();
    const syncedCurrent = threads.map((t) =>
      t.id === activeThreadId ? { ...t, messages } : t
    );
    const nextThread: ChatThread = {
      id: `thread-${Date.now()}`,
      title: `Conversation ${syncedCurrent.length + 1}`,
      messages: [
        {
          id: `msg-init-${Date.now()}`,
          role: 'assistant',
          text: `Fresh conversation ready for ${selectedBrand?.name || 'My Workspace'}. Wired sources stay intact.`,
          toolMode: 'chat',
          connectedSourceCount: resolvedContext.sources.length,
          createdAt: nowIso,
        },
      ],
      rollingSummary: '',
      updatedAt: nowIso,
    };
    onUpdateNode(node.id, {
      chatThreads: [nextThread, ...syncedCurrent].slice(0, 12),
      activeChatThreadId: nextThread.id,
      chatMessages: nextThread.messages,
      chatRollingSummary: '',
      updatedAt: nowIso,
    });
  };

  const handleDuplicateThread = (th: ChatThread) => {
    const nowIso = new Date().toISOString();
    const copy: ChatThread = {
      id: `thread-${Date.now()}`,
      title: `${th.title} (Copy)`,
      messages: [...(th.messages || [])],
      ...(th.rollingSummary ? { rollingSummary: th.rollingSummary } : {}),
      updatedAt: nowIso,
    };
    onUpdateNode(node.id, {
      chatThreads: [copy, ...threads].slice(0, 12),
      activeChatThreadId: copy.id,
      chatMessages: copy.messages,
      chatRollingSummary: copy.rollingSummary || '',
      updatedAt: nowIso,
    });
  };

  const handleDeleteThread = (threadId: string) => {
    if (threads.length <= 1) return;
    const remaining = threads.filter((t) => t.id !== threadId);
    const nextActive = threadId === activeThreadId ? remaining[0] : activeThread;
    onUpdateNode(node.id, {
      chatThreads: remaining,
      activeChatThreadId: nextActive?.id,
      chatMessages: nextActive?.messages || [],
      chatRollingSummary: nextActive?.rollingSummary || '',
      updatedAt: new Date().toISOString(),
    });
  };

  const selectedBrand = useMemo(() => {
    if (node.chatBrandId === null) return null;
    const targetId = node.chatBrandId || board.brandId;
    return brands.find((b) => b.id === targetId) || brands[0] || null;
  }, [brands, board.brandId, node.chatBrandId]);

  const resolvedContext = useMemo(
    () =>
      resolveChatConnectedContext({
        board,
        chatNodeId: node.id,
        brand: selectedBrand,
        promptText: draft,
      }),
    [board, node.id, selectedBrand, draft]
  );

  const activeTrigger = useMemo(() => detectInlineTrigger(draft, caretPos), [draft, caretPos]);

  const mergedSlashPrompts = useMemo(() => {
    const pinnedSet = new Set(pinnedPromptIds);
    return [...customPrompts, ...getLocalizedSlashPrompts()].sort(
      (a, b) => Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id))
    );
  }, [customPrompts, pinnedPromptIds]);

  useEffect(() => {
    if (pendingPrompt && pendingPrompt.text) {
      setDraft(pendingPrompt.text);
      setCaretPos(pendingPrompt.text.length);
      if (pendingPrompt.toolMode) setActiveTool(pendingPrompt.toolMode);
      onConsumePendingPrompt?.();
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [pendingPrompt, onConsumePendingPrompt]);

  const slashCandidates = useMemo(() => {
    if (activeTrigger?.type !== 'slash') return [];
    const q = activeTrigger.query.toLowerCase();
    return mergedSlashPrompts
      .filter(
        (item) =>
          item.command.toLowerCase().includes(q) ||
          item.label.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [activeTrigger, mergedSlashPrompts]);

  const effectiveMentionCatalog = useMemo(
    () =>
      workspaceMentionCatalog && workspaceMentionCatalog.length > 0
        ? workspaceMentionCatalog
        : buildWorkspaceMentionCatalog({ board }),
    [workspaceMentionCatalog, board]
  );

  useEffect(() => {
    if (activeTrigger?.type !== 'mention') {
      setMentionCategory(null);
      setMentionSubType(null);
    }
  }, [activeTrigger?.type]);

  const filteredMentions = useMemo(
    () =>
      filterWorkspaceMentions({
        catalog: effectiveMentionCatalog,
        query: activeTrigger?.type === 'mention' ? activeTrigger.query : '',
        activeCategory: mentionCategory,
        activeSubType: mentionSubType,
      }),
    [effectiveMentionCatalog, activeTrigger, mentionCategory, mentionSubType]
  );

  const focusPreset = node.chatFocusPreset || 'poppy-balanced';

  const handleApplySlash = (item: SlashPromptItem) => {
    if (!activeTrigger) return;
    const { nextText, nextCaret } = applyInlineTriggerSelection(
      draft,
      activeTrigger,
      item.promptText
    );
    setDraft(nextText);
    setCaretPos(nextCaret);
    setActiveTool(item.toolMode);
    setPopoverIndex(0);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(nextCaret, nextCaret);
    });
  };

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const { heightPx, overflowY } = computeAutoResizeHeight({
      scrollHeight: el.scrollHeight,
      minHeight: 36,
      maxHeight: 240,
    });
    el.style.height = `${heightPx}px`;
    el.style.overflowY = overflowY;
  }, [draft]);

  const handleApplyMention = (label: string) => {
    if (!activeTrigger) return;
    const { nextText, nextCaret } = applyInlineTriggerSelection(draft, activeTrigger, `@${label}`);
    setDraft(nextText);
    setCaretPos(nextCaret);
    setPopoverIndex(0);
    setMentionCategory(null);
    setMentionSubType(null);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const handleAttachImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const isTextDoc = /\.(txt|md|csv|json)$/i.test(file.name) || file.type.startsWith('text/');
    if (isTextDoc) {
      const text = await file.text();
      setDraft((prev) =>
        `${prev ? `${prev}\n\n` : ''}[Attached Document: ${file.name}]\n${text.slice(0, 2600)}`
      );
      return;
    }
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
      const reader = new FileReader();
      reader.onloadend = async () => {
        if (typeof reader.result !== 'string') return;
        const base64 = reader.result.split(',')[1] || reader.result;
        try {
          const resp = await aiFetch('/api/board/ingest-media', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName: file.name,
              mimeType: 'application/pdf',
              base64Data: base64,
              brandName: selectedBrand?.name || 'My Workspace',
            }),
          });
          const data = (await resp.json()) as { summary?: string; highlights?: string[] };
          const snippet = [data.summary, ...(data.highlights || [])].filter(Boolean).join('\n• ');
          setDraft((prev) =>
            `${prev ? `${prev}\n\n` : ''}[Attached PDF: ${file.name}]\n${(snippet || 'Analyze this attached PDF document.').slice(0, 2400)}`
          );
        } catch {
          setDraft((prev) => `${prev ? `${prev} ` : ''}[Attached PDF: ${file.name}] `);
        }
      };
      reader.readAsDataURL(file);
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        setAttachmentImageDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSend = async (
    overridePrompt?: string,
    overrideTool?: BoardChatToolMode,
    baseHistory?: AiBoardChatMessage[]
  ) => {
    const promptToSend = (overridePrompt ?? draft).trim();
    if (!promptToSend || isSending) return;

    const toolToUse = overrideTool ?? activeTool;
    const activeAttachment = attachmentImageDataUrl;
    const historyBase = baseHistory ?? messages;
    const nowIso = new Date().toISOString();

    // Detect /done, "I'm done", or explicit send-to-script phrases -> run Deliverable Extractor with No-Junk Guard
    const doneIntent = detectDoneToScriptCommand(promptToSend);

    if (doneIntent.isDone) {
      const userDoneMsg: AiBoardChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: promptToSend,
        toolMode: toolToUse,
        focusPreset,
        connectedSourceCount: resolvedContext.sources.length,
        createdAt: nowIso,
      };
      const withDonePrompt = [...historyBase, userDoneMsg];
      commitMessagesForActiveThread(withDonePrompt);
      if (!overridePrompt) {
        setDraft('');
        setCaretPos(0);
        setAttachmentImageDataUrl(null);
      }

      setErrorMsg(null);
      setIsSending(true);
      onGeneratingStateChange?.(node.id, true);

      try {
        const extractResp = await aiFetch('/api/board/extract-ready-post', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: historyBase.map((m) => ({ role: m.role, content: m.text })),
            connectedContext: resolvedContext.contextPromptBlock,
            manualFormatOverride: node.chatProductionFormat || 'auto',
            cameraGear,
            brandName: selectedBrand?.name || 'YouTuMax',
            boardTitle: board.title || 'Strategy Board',
          }),
        });
        const extracted = (await extractResp.json()) as ReadyProjectPayload & { error?: string };

        if (!extractResp.ok || !extracted?.hasValidDeliverable || !Array.isArray(extracted.items) || extracted.items.length < 2) {
          const noDraftNotice: AiBoardChatMessage = {
            id: `a-${Date.now() + 1}`,
            role: 'assistant',
            text: 'No finalized draft in this thread yet—tell me what to build or confirm your shot list/script first, then run /done.',
            toolMode: 'chat',
            focusPreset,
            connectedSourceCount: resolvedContext.sources.length,
            createdAt: new Date().toISOString(),
          };
          commitMessagesForActiveThread([...withDonePrompt, noDraftNotice]);
          return;
        }

        const formatMeta = PRODUCTION_FORMAT_META[extracted.productionFormat] || PRODUCTION_FORMAT_META.talking_head;
        const doneConfirmMsg: AiBoardChatMessage = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: `### Ready Post Exported · ${extracted.title}\n* **Format:** ${formatMeta.label} (${extracted.items.length} ${formatMeta.itemNoun})\n* **Summary:** ${extracted.summaryLine}${onCreateReadyPostFromChat ? '\n* **Board & Studio:** Updated your Ready Post card and loaded Production Studio.' : ''}`,
          toolMode: 'chat',
          focusPreset,
          connectedSourceCount: resolvedContext.sources.length,
          createdAt: new Date().toISOString(),
        };
        commitMessagesForActiveThread([...withDonePrompt, doneConfirmMsg]);
        onCreateReadyPostFromChat?.(extracted, node.id);
        requestAnimationFrame(() => {
          scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
        });
        void Promise.resolve(
          onSendToScriptStudio(extracted.title, buildReadyProjectDisplayText(extracted), {
            readyProject: extracted,
            productionFormat: extracted.productionFormat,
            sourceChatNodeId: node.id,
            cameraGear,
          })
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not extract Ready Post.';
        setErrorMsg(msg);
      } finally {
        setIsSending(false);
        onGeneratingStateChange?.(node.id, false);
      }
      return;
    }

    setErrorMsg(null);
    setIsSending(true);
    onGeneratingStateChange?.(node.id, true);

    const userMsg: AiBoardChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: promptToSend,
      toolMode: toolToUse,
      focusPreset,
      connectedSourceCount: resolvedContext.sources.length,
      ...(activeAttachment ? { imageDataUrl: activeAttachment } : {}),
      createdAt: nowIso,
    };

    const nextMessages = [...historyBase, userMsg];
    commitMessagesForActiveThread(nextMessages);
    if (!overridePrompt) {
      setDraft('');
      setCaretPos(0);
      setAttachmentImageDataUrl(null);
    }

    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    });

    const allBoardContext = [
      ...board.groups.map((g) => `[Group: ${g.title}]`),
      ...board.nodes
        .filter((n) => n.kind !== 'chat')
        .map((n) => {
          if (n.kind === 'visual-blueprint' && n.visualBlueprintData) {
            const vb = n.visualBlueprintData;
            const sceneLines = vb.scenes
              .slice(0, 12)
              .map(
                (s) =>
                  `  S${s.sceneNumber} [${s.startSec.toFixed(1)}-${s.endSec.toFixed(1)}s]: ${s.shotSize} | ${s.whatHappens}`
              )
              .join('\n');
            return `[VISUAL-BLUEPRINT: ${n.title}] (${vb.blueprintSummary.totalCuts} cuts, ${vb.blueprintSummary.pacingStyle})\n${sceneLines}`;
          }
          return `[${n.kind.toUpperCase()}${n.platform ? `/${n.platform}` : ''}: ${n.title}]${
            n.sourceUrl ? ` (${n.sourceUrl})` : ''
          }\n${(n.content || '').slice(0, 750)}`;
        }),
    ]
      .join('\n\n')
      .slice(0, 9000);

    const mentionedSources = resolveMentionedWorkspaceContext(
      promptToSend,
      effectiveMentionCatalog
    );
    const enrichedConnectedContext = [
      resolvedContext.contextPromptBlock,
      mentionedSources.contextBlock,
    ]
      .filter(Boolean)
      .join('\n\n');

    const activeRefAnalysisNode = board.nodes.find(
      (n) => n.kind !== 'chat' && Boolean(n.referenceAnalysis)
    );
    const referenceFormatFidelityPrompt = activeRefAnalysisNode?.referenceAnalysis
      ? buildFormatFidelitySystemPrompt(activeRefAnalysisNode.referenceAnalysis)
      : '';
    const businessDnaBoardNode = board.nodes.find(
      (n) =>
        n.kind === 'note' &&
        (n.id.startsWith('node-ns-dna-') || /business\s*&\s*creator\s*dna/i.test(n.title))
    );
    const creatorNervousSystemPrompt = businessDnaBoardNode?.content
      ? `CREATOR NERVOUS SYSTEM (STEP 2 · MY BUSINESS & CREATOR DNA):\n${businessDnaBoardNode.content.slice(0, 2200)}`
      : '';

    try {
      const resp = await aiFetch('/api/board/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: promptToSend,
          history: historyBase.map((m) => ({
            role: m.role === 'user' ? 'user' : 'model',
            text: m.text,
          })),
          rollingSummary: activeRollingSummary,
          threadId: activeThreadId,
          connectedContext: enrichedConnectedContext,
          allBoardContext,
          brandVoiceBlock: resolvedContext.brandVoiceBlock,
          brandName: selectedBrand?.name || 'My Workspace',
          brandId: selectedBrand?.id,
          focusPreset,
          toolMode: toolToUse,
          productionFormat: node.chatProductionFormat || 'auto',
          cameraGear,
          ecoMode: ultraEcoMode,
          soundMoreHuman: settings.soundMoreHuman,
          watchVideoFrames: settings.watchVideoFrames,
          ...(creatorNervousSystemPrompt ? { creatorNervousSystemPrompt } : {}),
          ...(referenceFormatFidelityPrompt ? { referenceFormatFidelityPrompt } : {}),
          ...(activeSkill ? { activeSkill } : {}),
          ...(activeAttachment ? { attachmentImageDataUrl: activeAttachment } : {}),
          ...(activePersonalization ? { activePersonalization } : {}),
          ...(creatorMemory ? { creatorMemory } : {}),
          ...((): { pendingPreferenceProposals?: BrainPreferenceProposal[] } => {
            const latestPending = [...historyBase]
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
        }),
      });

      const data = (await resp.json()) as {
        reply?: string;
        rollingSummary?: string;
        mindmap?: MindmapStructure;
        imageDataUrl?: string;
        landingPageHtml?: string;
        presentationSlides?: Array<{ title: string; bullets: string[]; speakerNote?: string }>;
        conceptTitle?: string;
        discoveredVideos?: ReferenceVideoItem[];
        citations?: WebCitation[];
        proposedPreferences?: BrainPreferenceProposal[];
        committedPreferences?: BrainPreferenceProposal[];
        updatedPreferences?: UpdatedBrainPreferencesPayload;
        estimatedTokens?: number;
        error?: string;
      };

      if (!resp.ok) {
        throw new Error(data.error || 'AI Chat request failed.');
      }

      if (data.updatedPreferences && onApplyBrainPreferencesUpdate) {
        onApplyBrainPreferencesUpdate(activeProfileId, data.updatedPreferences);
      }

      const committedViaText =
        Array.isArray(data.committedPreferences) && data.committedPreferences.length > 0;
      const replyIso = new Date().toISOString();
      const assistantMsg: AiBoardChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: data.reply || 'Done.',
        toolMode: toolToUse,
        focusPreset,
        connectedSourceCount: resolvedContext.sources.length,
        ...(typeof data.estimatedTokens === 'number'
          ? { estimatedTokens: data.estimatedTokens }
          : {}),
        ...(data.imageDataUrl ? { imageDataUrl: data.imageDataUrl } : {}),
        ...(data.landingPageHtml ? { landingPageHtml: data.landingPageHtml } : {}),
        ...(Array.isArray(data.presentationSlides) && data.presentationSlides.length > 0
          ? { presentationSlides: data.presentationSlides }
          : {}),
        ...(Array.isArray(data.discoveredVideos) && data.discoveredVideos.length > 0
          ? { discoveredVideos: data.discoveredVideos }
          : {}),
        ...(Array.isArray(data.citations) && data.citations.length > 0
          ? { citations: data.citations }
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
        createdAt: replyIso,
      };

      const resolvedPriorMessages = committedViaText
        ? nextMessages.map((m) =>
            m.role === 'assistant' &&
            Array.isArray(m.proposedPreferences) &&
            m.proposedPreferences.length > 0 &&
            (!m.preferenceCardState || m.preferenceCardState === 'pending')
              ? {
                  ...m,
                  preferenceCardState: 'saved' as BrainPreferenceCardState,
                  committedPreferences: data.committedPreferences,
                }
              : m
          )
        : nextMessages;

      commitMessagesForActiveThread(
        [...resolvedPriorMessages, assistantMsg],
        {},
        typeof data.rollingSummary === 'string' ? data.rollingSummary : undefined
      );

      if (data.mindmap && Array.isArray(data.mindmap.branches) && data.mindmap.branches.length > 0) {
        onSpawnMindmap(data.mindmap, node);
      } else if (data.imageDataUrl) {
        onSpawnOutputCard({
          title: data.conceptTitle || 'Visual Cover Concept',
          content: data.reply || '',
          outputFormat: toolToUse === 'static-ad' ? 'static-ad' : 'concept',
          imageDataUrl: data.imageDataUrl,
          nearNode: node,
        });
      }

      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach YouTuMax Agent chat.');
    } finally {
      setIsSending(false);
      onGeneratingStateChange?.(node.id, false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (activeTrigger?.type === 'slash' && slashCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setPopoverIndex((i) => (i + 1) % slashCandidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setPopoverIndex((i) => (i - 1 + slashCandidates.length) % slashCandidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        handleApplySlash(slashCandidates[popoverIndex % slashCandidates.length]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setCaretPos(0);
        return;
      }
    }

    if (activeTrigger?.type === 'mention') {
      const listLen =
        filteredMentions.mode === 'categories'
          ? filteredMentions.categoryRows.length
          : filteredMentions.items.length;
      if (e.key === 'ArrowDown' && listLen > 0) {
        e.preventDefault();
        setPopoverIndex((i) => (i + 1) % listLen);
        return;
      }
      if (e.key === 'ArrowUp' && listLen > 0) {
        e.preventDefault();
        setPopoverIndex((i) => (i - 1 + listLen) % listLen);
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && listLen > 0) {
        e.preventDefault();
        if (filteredMentions.mode === 'categories') {
          const pickedCat =
            filteredMentions.categoryRows[popoverIndex % filteredMentions.categoryRows.length];
          if (pickedCat) {
            setMentionCategory(pickedCat.meta.id);
            setMentionSubType(null);
            setPopoverIndex(0);
          }
        } else {
          const pickedItem =
            filteredMentions.items[popoverIndex % filteredMentions.items.length];
          if (pickedItem) {
            handleApplyMention(pickedItem.insertToken);
          }
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (mentionCategory) {
          setMentionCategory(null);
          setMentionSubType(null);
          setPopoverIndex(0);
        } else {
          setCaretPos(0);
        }
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleCopy = (msgId: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(msgId);
    setTimeout(() => setCopiedId((cur) => (cur === msgId ? null : cur)), 1500);
  };

  const fontSizeClass =
    settings.fontSize === 'sm'
      ? 'text-[12px]'
      : settings.fontSize === 'lg'
        ? 'text-[14px]'
        : settings.fontSize === 'xl'
          ? 'text-[15px]'
          : 'text-[13px]';

  const msgWidthClass =
    settings.messageWidth === 'compact'
      ? 'max-w-[78%]'
      : settings.messageWidth === 'wide'
        ? 'max-w-[96%]'
        : settings.messageWidth === 'full'
          ? 'max-w-full'
          : 'max-w-[90%]';

  return (
    <div
      data-testid={mobileFullScreen ? 'ai-board-mobile-chat' : `ai-board-chat-${node.id}`}
      className={`ab-card relative flex flex-col transition-shadow ${
        mobileFullScreen || isFullscreen
          ? 'w-full h-full min-h-0 flex-1 rounded-2xl border border-[var(--ab-border)] shadow-2xl'
          : `rounded-2xl border shadow-2xl ${
              isWireTargetActive
                ? 'ring-2 ring-[var(--ab-accent)] border-[var(--ab-accent)]'
                : 'border-[var(--ab-border)]'
            }`
      }`}
      style={{
        ...(mobileFullScreen || isFullscreen
          ? {}
          : { width: node.width, height: node.height }),
        backgroundColor: 'var(--ab-surface)',
        color: 'var(--ab-text)',
      }}
      onPointerDown={(e) => {
        if (!mobileFullScreen) e.stopPropagation();
      }}
    >
      <input
        ref={attachInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,application/pdf,.pdf,.txt,.md"
        className="hidden"
        onChange={handleAttachImage}
      />

      {/* Left Input Connector Port (desktop canvas only) */}
      {!mobileFullScreen && !isFullscreen && (
        <button
          type="button"
          aria-label={tUi('board:chatNode.connectWiredSourceToAiChat')}
          title={tUi('board:chatNode.dropWireHereToFeedSources')}
          onClick={(e) => {
            e.stopPropagation();
            onCompleteWireToChat(node.id);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            onCompleteWireToChat(node.id);
          }}
          className={`absolute -left-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-transform cursor-pointer z-20 ${
            isWireTargetActive
              ? 'scale-125 bg-[var(--ab-accent)] border-white text-white shadow-lg'
              : 'bg-[var(--ab-surface-elevated)] border-[var(--ab-accent)] text-[var(--ab-accent)] hover:scale-110'
          }`}
        >
          <Plus className="w-3 h-3" />
        </button>
      )}

      {/* Header */}
      <div
        onPointerDown={mobileFullScreen || isFullscreen ? undefined : onStartDrag}
        className={`relative flex flex-col gap-2 px-3.5 py-2.5 border-b border-[var(--ab-border)] select-none shrink-0 ${
          mobileFullScreen || isFullscreen ? '' : 'cursor-grab active:cursor-grabbing rounded-t-2xl'
        }`}
        style={{ backgroundColor: 'var(--ab-surface-elevated)' }}
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
            <button
              type="button"
              aria-label={tUi('board:chatNode.toggleConversationsList')}
              title={tUi('board:chatNode.conversations')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setShowThreadsSidebar((s) => !s)}
              className={`p-1.5 rounded-lg border cursor-pointer shrink-0 ${
                showThreadsSidebar
                  ? 'border-[var(--ab-accent)] bg-[var(--ab-accent-soft)] text-[var(--ab-accent)]'
                  : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
              }`}
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>

            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold truncate flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-[var(--ab-accent)] shrink-0" />
                <span className="truncate">
                  {migrateLegacyBrandText(node.title || 'AI Agent')}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[var(--ab-muted)] flex items-center gap-1.5 truncate">
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setShowSourcesList((s) => !s)}
                  className="underline decoration-dotted underline-offset-2 hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap"
                >
                  {resolvedContext.sources.length}{' '}{tUi('board:chatNode.active')}{' '}{resolvedContext.wiredGroupTitles.length > 0
                    ? ` · ${resolvedContext.wiredGroupTitles.length} groups`
                    : ''}
                  {resolvedContext.pausedCount > 0 ? ` (${resolvedContext.pausedCount} paused)` : ''}
                </button>
                {resolvedContext.unwiredCount > 0 && onWireAllToChat && (
                  <button
                    type="button"
                    data-testid="chat-wire-all-header-btn"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onWireAllToChat(node.id)}
                    title={tUi('board:chatNode.wireAllGroupsCardsOnThis')}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 text-[10px] font-semibold cursor-pointer hover:bg-sky-500/25"
                  >
                    <Link2 className="w-2.5 h-2.5" />{tUi('board:chatNode.wireAll')}{resolvedContext.unwiredCount})
                  </button>
                )}
                <span>·</span>
                <span className="text-emerald-400">{tUi('board:chatNode.aiAgent')}</span>
              </div>
            </div>
          </div>

          <div
            className="flex items-center gap-1 shrink-0"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {onOpenApiModal && (
              <button
                type="button"
                onClick={() => onOpenApiModal(node.id)}
                title={tUi('board:chatNode.openApiKeyManagerForThis')}
                className="px-2 py-1 rounded-lg border border-[var(--ab-border)] text-[10px] font-mono font-bold text-cyan-400 hover:border-cyan-400 cursor-pointer"
              >{tUi('board:chatNode.api')}{' '}</button>
            )}

            <button
              type="button"
              aria-label={tUi('board:chatNode.chatSettings')}
              title={tUi('board:chatNode.chatSettingsSoundMoreHumanWidth')}
              onClick={() => setShowSettingsPopover((s) => !s)}
              className={`p-1.5 rounded-lg cursor-pointer ${
                showSettingsPopover
                  ? 'text-[var(--ab-accent)] bg-[var(--ab-accent-soft)]'
                  : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
            </button>

            {!mobileFullScreen && onToggleFullscreen && (
              <button
                type="button"
                aria-label={isFullscreen ? tUi('board:auto.exitFullscreenChat') : tUi('board:auto.fullscreenChatF')}
                title={tUi('board:chatNode.toggleFullscreenF')}
                onClick={() => onToggleFullscreen(node.id)}
                className="p-1.5 rounded-lg text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            )}

            {!mobileFullScreen && onForkChat && (
              <button
                type="button"
                aria-label={tUi('board:chatNode.forkAiChatBranch')}
                title={tUi('board:chatNode.forkChatWithAllWiredSources')}
                onClick={() => onForkChat(node.id)}
                className="p-1.5 rounded-lg text-[var(--ab-muted)] hover:text-[var(--ab-accent)] cursor-pointer"
              >
                <GitFork className="w-3.5 h-3.5" />
              </button>
            )}

            {!mobileFullScreen && !isFullscreen && (
              <button
                type="button"
                aria-label={tUi('board:chatNode.deleteAiChatNode')}
                title={tUi('board:chatNode.removeChatNode')}
                onClick={() => onDeleteNode(node.id)}
                className="p-1.5 rounded-lg text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div
          className="flex items-center gap-1.5 min-w-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="w-28 shrink-0">
            <ObsidianSelect
              size="sm"
              ariaLabel={tUi('board:ariaLabels.brandVoiceDna')}
              value={node.chatBrandId === null ? '__none__' : node.chatBrandId || board.brandId}
              onChange={(val) =>
                onUpdateNode(node.id, {
                  chatBrandId: val === '__none__' ? null : val,
                })
              }
              options={[
                ...brands.map((b) => ({ value: b.id, label: b.name })),
                { value: '__none__', label: 'No Brand' },
              ]}
            />
          </div>

          <div className="flex-1 min-w-0">
            <ObsidianSelect
              size="sm"
              ariaLabel={tUi('board:ariaLabels.aiFocusMode')}
              value={effectiveSkillId ? `skill:${effectiveSkillId}` : focusPreset}
              onChange={(val) => {
                if (val === '__add_skill__') {
                  onOpenSkillTrainer?.();
                  return;
                }
                if (val.startsWith('skill:')) {
                  const sid = val.slice(6);
                  onUpdateNode(node.id, { chatSkillId: sid });
                  onSelectSkill?.(sid);
                } else {
                  onUpdateNode(node.id, {
                    chatSkillId: null,
                    chatFocusPreset: val as ChatFocusPreset,
                  });
                  onSelectSkill?.(null);
                }
              }}
              className={activeSkill ? '!border-sky-400' : ''}
              options={[
                ...FOCUS_OPTIONS.map<ObsidianSelectOption>((opt) => ({
                  value: opt.id,
                  label: tUi(`board:focusOptions.${opt.id}`),
                  group: tUi('board:focusOptions.groupCore'),
                })),
                ...customSkills.map<ObsidianSelectOption>((sk) => ({
                  value: `skill:${sk.id}`,
                  label: `★ ${sk.name} (${sk.scope === 'today' ? tUi('board:focusOptions.scopeToday') : tUi('board:focusOptions.scopeExpert')})`,
                  group: tUi('board:focusOptions.groupSkills'),
                })),
                {
                  value: '__add_skill__',
                  label: '+ Add / Research a New Skill...',
                  group: 'Actions',
                },
              ]}
            />
          </div>

          {(() => {
            const autoFormat = detectProductionFormat({
              manualOverride: 'auto',
              toolMode: activeTool,
              connectedContext: resolvedContext.contextPromptBlock,
            });
            return (
              <div className="min-w-[176px] w-auto shrink-0 whitespace-nowrap">
                <ObsidianSelect
                  size="sm"
                  ariaLabel={tUi('board:ariaLabels.productionFormat')}
                  data-testid="board-chat-format-select"
                  title={tUi('board:chatNode.outputProductionFormat')}
                  value={node.chatProductionFormat || 'auto'}
                  onChange={(val) => {
                    onUpdateNode(node.id, {
                      chatProductionFormat:
                        val === 'auto' ? undefined : (val as ProductionFormat),
                    });
                  }}
                  options={[
                    {
                      value: 'auto',
                      label: `Auto · ${PRODUCTION_FORMAT_META[autoFormat].shortLabel}`,
                    },
                    ...ALL_PRODUCTION_FORMATS.map((fmt) => ({
                      value: fmt,
                      label: PRODUCTION_FORMAT_META[fmt].label,
                    })),
                  ]}
                />
              </div>
            );
          })()}

          {onOpenSkillTrainer && (
            <button
              type="button"
              data-testid="ai-board-chat-add-skill-btn"
              onClick={onOpenSkillTrainer}
              title={tUi('board:chatNode.trainResearchACustomSpecialistSkill')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                activeSkill
                  ? 'border-[#38bdf8]/50 bg-[#38bdf8]/15 text-[#38bdf8]'
                  : 'border-white/[0.1] text-[#D4D4D8] hover:border-white/[0.22]'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>{activeSkill ? tUi('board:auto.skill') : tUi('board:auto.skill2')}</span>
            </button>
          )}
        </div>

        {activeSkill && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg border border-sky-500/35 bg-sky-500/10 text-[10px]"
          >
            <div className="min-w-0 flex items-center gap-1.5">
              <GraduationCap className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="truncate font-semibold text-sky-300">{tUi('board:chatNode.activeSkill')}{' '}{activeSkill.name}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenSkillTrainer && (
                <button
                  type="button"
                  onClick={onOpenSkillTrainer}
                  className="underline text-sky-300 cursor-pointer"
                >{tUi('board:chatNode.edit')}{' '}</button>
              )}
              <button
                type="button"
                onClick={() => {
                  onUpdateNode(node.id, { chatSkillId: null });
                  onSelectSkill?.(null);
                }}
                className="text-sky-300 hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Settings Gear Popover */}
        {showSettingsPopover && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute right-3 top-full mt-1.5 w-72 rounded-xl border border-[var(--ab-border)] shadow-2xl p-3.5 z-50 space-y-2.5 text-xs"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <div className="flex items-center justify-between font-bold text-[11px] uppercase tracking-wider text-sky-400">
              <span>{tUi('board:chatNode.chatPreferences')}</span>
              <button type="button" onClick={() => setShowSettingsPopover(false)}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>{tUi('board:chatNode.soundMoreHumanMode')}</span>
              <input
                type="checkbox"
                checked={settings.soundMoreHuman}
                onChange={(e) => updateSettings({ soundMoreHuman: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>{tUi('board:chatNode.watchVideoFramesVisualAi')}</span>
              <input
                type="checkbox"
                checked={settings.watchVideoFrames}
                onChange={(e) => updateSettings({ watchVideoFrames: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>{tUi('board:chatNode.autoSendAfterRecording')}</span>
              <input
                type="checkbox"
                checked={settings.autoSendRecording}
                onChange={(e) => updateSettings({ autoSendRecording: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>{tUi('board:chatNode.viewTranscriptWhenRecording')}</span>
              <input
                type="checkbox"
                checked={settings.showTranscriptRecording}
                onChange={(e) => updateSettings({ showTranscriptRecording: e.target.checked })}
              />
            </label>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <div className="text-[10px] text-[var(--ab-muted)] mb-1">{tUi('board:chatNode.fontSize')}</div>
                <ObsidianSelect
                  size="sm"
                  ariaLabel={tUi('board:ariaLabels.chatFontSize')}
                  value={settings.fontSize}
                  onChange={(val) =>
                    updateSettings({ fontSize: val as ChatNodeSettings['fontSize'] })
                  }
                  options={[
                    { value: 'sm', label: 'Small' },
                    { value: 'md', label: 'Medium' },
                    { value: 'lg', label: 'Large' },
                    { value: 'xl', label: 'Extra Large' },
                  ]}
                />
              </div>
              <div>
                <div className="text-[10px] text-[var(--ab-muted)] mb-1">{tUi('board:chatNode.messageWidth')}</div>
                <ObsidianSelect
                  size="sm"
                  ariaLabel={tUi('board:ariaLabels.messageWidth')}
                  value={settings.messageWidth}
                  onChange={(val) =>
                    updateSettings({
                      messageWidth: val as ChatNodeSettings['messageWidth'],
                    })
                  }
                  options={[
                    { value: 'compact', label: 'Compact' },
                    { value: 'balanced', label: 'Balanced' },
                    { value: 'wide', label: 'Wide' },
                    { value: 'full', label: 'Full Width' },
                  ]}
                />
              </div>
            </div>

            <div className="pt-1.5 border-t border-[var(--ab-border)] flex justify-between items-center">
              <span className="text-[10px] text-[var(--ab-muted)]">{tUi('board:chatNode.resetCurrentThread')}</span>
              <button
                type="button"
                onClick={() => {
                  commitMessagesForActiveThread(
                    [
                      {
                        id: `msg-clear-${Date.now()}`,
                        role: 'assistant',
                        text: `Thread cleared. ${resolvedContext.sources.length} wired sources remain active.`,
                        toolMode: 'chat',
                        connectedSourceCount: resolvedContext.sources.length,
                        createdAt: new Date().toISOString(),
                      },
                    ],
                    {},
                    ''
                  );
                  setShowSettingsPopover(false);
                }}
                className="px-2 py-1 rounded bg-red-500/15 border border-red-500/35 text-red-300 text-[10px] font-semibold cursor-pointer hover:bg-red-500/25"
              >{tUi('board:chatNode.clearChat')}{' '}</button>
            </div>
          </div>
        )}
      </div>

      {/* Wired Sources Popover Strip with 1-Click Wire All & Per-Wire Pause/Resume */}
      {showSourcesList && (
        <div
          className="px-4 py-2.5 border-b border-[var(--ab-border)] text-xs space-y-2"
          style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-wider text-[var(--ab-muted)]">
            <span>{tUi('board:chatNode.wiredSources')}{resolvedContext.sources.length}{' '}{tUi('board:chatNode.active2')}{' '}{resolvedContext.pausedCount}{' '}{tUi('board:chatNode.paused')}{' '}</span>
            <div className="flex items-center gap-2">
              {onWireAllToChat && (
                <button
                  type="button"
                  data-testid="chat-wire-all-popover-btn"
                  onClick={() => onWireAllToChat(node.id)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#ffffff] text-slate-950 font-sans font-bold text-[10px] cursor-pointer"
                >
                  <Link2 className="w-2.5 h-2.5" />{tUi('board:chatNode.wireAllBoardGroupsCards')}{' '}</button>
              )}
              <button
                type="button"
                onClick={() => setShowSourcesList(false)}
                className="text-[var(--ab-accent)] hover:underline cursor-pointer"
              >{tUi('board:chatNode.close')}{' '}</button>
            </div>
          </div>

          {/* Wired Edges with Pause / Resume controls */}
          {board.edges.filter((e) => e.targetId === node.id).length > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-1">
              {board.edges
                .filter((e) => e.targetId === node.id)
                .map((edge) => {
                  const label =
                    edge.sourceType === 'group'
                      ? board.groups.find((g) => g.id === edge.sourceId)?.title || edge.label || 'Group'
                      : board.nodes.find((n) => n.id === edge.sourceId)?.title || edge.label || 'Card';
                  return (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => onTogglePauseEdge?.(edge.id)}
                      title={edge.isPaused ? tUi('board:auto.clickToResumeThisWire') : tUi('board:auto.clickToPauseThisWire')}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-medium cursor-pointer ${
                        edge.isPaused
                          ? 'border-slate-700 bg-slate-900/60 text-slate-500 line-through'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      }`}
                    >
                      {edge.isPaused ? <Play className="w-2.5 h-2.5" /> : <Pause className="w-2.5 h-2.5" />}
                      <span className="truncate max-w-[140px]">
                        {edge.sourceType === 'group' ? `Group: ${label}` : label}
                      </span>
                    </button>
                  );
                })}
            </div>
          )}

          {resolvedContext.sources.length === 0 ? (
            <p className="text-[var(--ab-muted)] text-xs">{tUi('board:chatNode.clickWireAllBoardGroupsCards')}{' '}</p>
          ) : (
            <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
              {resolvedContext.sources.map((src) => (
                <div
                  key={src.id}
                  className="flex items-center justify-between gap-2 text-xs py-1 border-b border-[var(--ab-border)]/50 last:border-0"
                >
                  <span className="truncate font-medium">{src.title}</span>
                  <span className="text-[10px] font-mono text-[var(--ab-muted)] shrink-0">
                    {src.via === 'group' ? src.viaLabel : src.via}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Split: Optional Conversations Sidebar + Messages Stream */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {showThreadsSidebar && (
          <div
            className="w-48 border-r border-[var(--ab-border)] flex flex-col shrink-0"
            style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
          >
            <div className="p-2 border-b border-[var(--ab-border)]">
              <button
                type="button"
                onClick={handleCreateThread}
                className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--ab-accent)] text-white text-[11px] font-semibold cursor-pointer"
              >
                <Plus className="w-3 h-3" />{' '}{tUi('board:chatNode.newConversation')}{' '}</button>
            </div>
            <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
              {threads.map((th) => {
                const isActive = th.id === activeThreadId;
                return (
                  <div
                    key={th.id}
                    className={`group rounded-lg px-2 py-1.5 text-xs flex items-center justify-between gap-1 cursor-pointer ${
                      isActive
                        ? 'bg-[var(--ab-accent-soft)] text-[var(--ab-accent)] font-semibold'
                        : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                    }`}
                    onClick={() => handleSelectThread(th.id)}
                  >
                    {editingThreadId === th.id ? (
                      <input
                        autoFocus
                        value={editingThreadTitle}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setEditingThreadTitle(e.target.value)}
                        onBlur={() => {
                          const next = threads.map((item) =>
                            item.id === th.id
                              ? { ...item, title: editingThreadTitle.trim() || item.title }
                              : item
                          );
                          onUpdateNode(node.id, { chatThreads: next });
                          setEditingThreadId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                        className="w-full bg-transparent text-xs focus:outline-none border-b border-sky-400"
                      />
                    ) : (
                      <span className="truncate">{th.title}</span>
                    )}
                    <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        title={tUi('board:chatNode.renameConversation')}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingThreadId(th.id);
                          setEditingThreadTitle(th.title);
                        }}
                        className="p-0.5 hover:text-[var(--ab-text)]"
                      >
                        <Edit3 className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        title={tUi('board:chatNode.duplicateConversation')}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDuplicateThread(th);
                        }}
                        className="p-0.5 hover:text-[var(--ab-text)]"
                      >
                        <Copy className="w-2.5 h-2.5" />
                      </button>
                      {threads.length > 1 && (
                        <button
                          type="button"
                          title={tUi('board:chatNode.deleteConversation')}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteThread(th.id);
                          }}
                          className="p-0.5 hover:text-red-400"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Message Stream */}
        <div
          ref={scrollRef}
          data-wheel-isolated="true"
          onWheel={(e) => e.stopPropagation()}
          className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3.5"
        >
          {messages.map((msg, msgIdx) => {
            const hookChips =
              msg.role === 'assistant' && msg.toolMode === 'hook-pack'
                ? extractHookCandidates(msg.text)
                : [];
            return (
              <div
                key={msg.id}
                className={`group flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`${msgWidthClass} rounded-xl px-3.5 py-2.5 ${fontSizeClass} leading-relaxed ${
                    msg.role === 'user'
                      ? 'text-white whitespace-pre-wrap'
                      : 'border border-[var(--ab-border)] w-full'
                  }`}
                  style={
                    msg.role === 'user'
                      ? { backgroundColor: 'var(--ab-accent)' }
                      : { backgroundColor: 'var(--ab-surface-elevated)', color: 'var(--ab-text)' }
                  }
                >
                  {msg.imageDataUrl && (
                    <img
                      src={msg.imageDataUrl}
                      alt={tUi('board:chatNode.visualAttachmentOrGeneratedCover')}
                      className="w-full rounded-lg mb-2.5 border border-[var(--ab-border)] max-h-60 object-contain"
                    />
                  )}

                  {editingMessageId === msg.id ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={editingMessageText}
                        onChange={(e) => setEditingMessageText(e.target.value)}
                        className="w-full rounded-lg bg-black/25 p-2 text-xs text-white focus:outline-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingMessageId(null)}
                          className="px-2 py-1 rounded text-[11px] bg-black/20"
                        >{tUi('board:chatNode.cancel')}{' '}</button>
                        <button
                          type="button"
                          onClick={() => {
                            const trimmed = editingMessageText.trim();
                            setEditingMessageId(null);
                            if (trimmed) {
                              const slicedHistory = messages.slice(0, msgIdx);
                              void handleSend(trimmed, msg.toolMode, slicedHistory);
                            }
                          }}
                          className="px-2.5 py-1 rounded text-[11px] font-bold bg-white text-slate-900"
                        >{tUi('board:chatNode.saveReSend')}{' '}</button>
                      </div>
                    </div>
                  ) : msg.role === 'assistant' ? (
                    <StructuredAiMessage text={msg.text} />
                  ) : (
                    <div>{msg.text}</div>
                  )}

                  {/* Clickable Extracted Hooks */}
                  {hookChips.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-[var(--ab-border)] space-y-1">
                      <div className="text-[10px] font-mono uppercase text-[var(--ab-muted)]">{tUi('board:chatNode.clickAnyHookToCopy')}{' '}</div>
                      <div className="flex flex-wrap gap-1">
                        {hookChips.map((hk, hi) => (
                          <button
                            key={hi}
                            type="button"
                            onClick={() => handleCopy(`${msg.id}-hk-${hi}`, hk)}
                            className="text-left px-2 py-1 rounded-md border border-[var(--ab-border)] bg-[var(--ab-surface)] hover:border-[var(--ab-accent)] text-[11px] cursor-pointer"
                          >
                            {copiedId === `${msg.id}-hk-${hi}` ? 'Copied: ' : ''}
                            {hk.slice(0, 56)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Interactive Sandboxed Landing Page HTML Preview */}
                  {msg.landingPageHtml && (
                    <div className="mt-3 pt-2.5 border-t border-[var(--ab-border)] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono uppercase text-emerald-400">{tUi('board:chatNode.landingPageHtmlReady')}{' '}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenLandingPreviewIds((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                            }
                            className="px-2 py-1 rounded bg-[var(--ab-accent)] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            {openLandingPreviewIds[msg.id] ? tUi('board:auto.hidePreview') : tUi('board:auto.liveHtmlPreview')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTool('landing-page');
                              setDraft('Refine the landing page above: sharpen the hero headline, add stronger social proof bullets, and tighten the primary CTA.');
                              textareaRef.current?.focus();
                            }}
                            className="px-2 py-1 rounded border border-sky-400/50 text-sky-300 text-[11px] cursor-pointer"
                          >{tUi('board:chatNode.refinePage')}{' '}</button>
                          <button
                            type="button"
                            onClick={() => handleCopy(`${msg.id}-html`, msg.landingPageHtml!)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--ab-border)] text-[11px] cursor-pointer"
                          >
                            <Code2 className="w-3 h-3" />
                            {copiedId === `${msg.id}-html` ? tUi('board:auto.htmlCopied') : tUi('board:auto.copyHtml')}
                          </button>
                        </div>
                      </div>
                      {openLandingPreviewIds[msg.id] && (
                        <iframe
                          sandbox=""
                          srcDoc={msg.landingPageHtml}
                          title={tUi('board:chatNode.landingPageHtmlPreview')}
                          className="w-full h-72 rounded-xl border border-[var(--ab-border)] bg-[#070B0E]"
                        />
                      )}
                    </div>
                  )}

                  {/* Web grounding runs silently behind the scenes without cluttering chat UI */}

                  {/* Presentation Slide Cards */}
                  {msg.presentationSlides && msg.presentationSlides.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-[var(--ab-border)] grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {msg.presentationSlides.map((sl, si) => (
                        <div
                          key={si}
                          className="rounded-lg border border-[var(--ab-border)] p-2.5 text-xs space-y-1"
                          style={{ backgroundColor: 'var(--ab-surface)' }}
                        >
                          <div className="font-bold text-sky-400 text-[11px] tabular-nums">{tUi('board:chatNode.slide')}{' '}{si + 1} · {sl.title}
                          </div>
                          <ul className="space-y-0.5 text-[11px] text-[var(--ab-muted)]">
                            {sl.bullets.map((b, bi) => (
                              <li key={bi}>• {b}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Set 4: Inline Confirm-to-Save Creator Brain Preference Card */}
                  {msg.role === 'assistant' &&
                    ((msg.proposedPreferences && msg.proposedPreferences.length > 0) ||
                      (msg.committedPreferences && msg.committedPreferences.length > 0)) && (
                      <BrainPreferenceConfirmCard
                        compact
                        profileId={activeProfileId}
                        profileName={activeProfileName || selectedBrand?.name || 'Creator Studio'}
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
                          commitMessagesForActiveThread(
                            messages.map((m) =>
                              m.id === msg.id
                                ? {
                                    ...m,
                                    committedPreferences: savedItems,
                                    preferenceCardState: 'saved' as BrainPreferenceCardState,
                                  }
                                : m
                            )
                          );
                        }}
                        onUndoSuccess={(updated) => {
                          onApplyBrainPreferencesUpdate?.(activeProfileId, updated);
                          commitMessagesForActiveThread(
                            messages.map((m) =>
                              m.id === msg.id
                                ? {
                                    ...m,
                                    preferenceCardState: 'undone' as BrainPreferenceCardState,
                                  }
                                : m
                            )
                          );
                        }}
                        onDismiss={() => {
                          commitMessagesForActiveThread(
                            messages.map((m) =>
                              m.id === msg.id
                                ? {
                                    ...m,
                                    preferenceCardState: 'dismissed' as BrainPreferenceCardState,
                                  }
                                : m
                            )
                          );
                        }}
                      />
                    )}

                  {/* Discovered Videos */}
                  {msg.discoveredVideos && msg.discoveredVideos.length > 0 && (
                    <div
                      data-testid={`chat-discovered-videos-${msg.id}`}
                      className="mt-3 pt-2.5 border-t border-[var(--ab-border)] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--ab-muted)]">{tUi('board:chatNode.liveVideosFound')}{msg.discoveredVideos.length})
                        </span>
                        {onDropVideoOnBoard && (
                          <button
                            type="button"
                            onClick={() => {
                              msg.discoveredVideos?.forEach((v) => onDropVideoOnBoard(v));
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-white cursor-pointer"
                            style={{ backgroundColor: 'var(--ab-accent)' }}
                          >
                            <Plus className="w-3 h-3" />{tUi('board:chatNode.addAllToInspiration')}{' '}</button>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        {msg.discoveredVideos.map((vid) => (
                          <div
                            key={vid.id}
                            className="flex items-center gap-2.5 p-2 rounded-lg border border-[var(--ab-border)]"
                            style={{ backgroundColor: 'var(--ab-surface)' }}
                          >
                            {vid.thumbnailUrl && (
                              <img
                                src={vid.thumbnailUrl}
                                alt={vid.title}
                                referrerPolicy="no-referrer"
                                className="w-12 h-14 rounded-md object-cover shrink-0 border border-[var(--ab-border)]"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-[var(--ab-text)] line-clamp-1">
                                {vid.title}
                              </div>
                              <div className="text-[10px] font-mono text-[var(--ab-muted)] truncate">
                                {vid.creatorHandle} · {vid.platform.toUpperCase()} · {vid.durationLabel}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 mt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSaveToVault({
                                      title: vid.title,
                                      content: `${vid.openingHook}\nURL: ${vid.sourceUrl || ''}\nCreator: ${vid.creatorHandle}`,
                                      kind: 'script',
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold hover:underline cursor-pointer"
                                >
                                  <BookmarkPlus className="w-2.5 h-2.5" />{tUi('board:chatNode.saveToVault')}{' '}</button>
                                {onDropVideoOnBoard && (
                                  <button
                                    type="button"
                                    onClick={() => onDropVideoOnBoard(vid)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--ab-accent-soft)] text-[var(--ab-accent)] text-[10px] font-semibold hover:underline cursor-pointer"
                                  >
                                    <Plus className="w-2.5 h-2.5" />{tUi('board:chatNode.addToInspiration')}{' '}</button>
                                )}
                                <a
                                  href={vid.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] text-[var(--ab-muted)] hover:text-[var(--ab-text)]"
                                >
                                  <Play className="w-2.5 h-2.5" />{tUi('board:chatNode.watch')}{' '}<ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* User turn Edit / Delete controls */}
                {msg.role === 'user' && editingMessageId !== msg.id && (
                  <div className="hidden group-hover:flex items-center gap-2 mt-1 text-[10px] text-[var(--ab-muted)]">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMessageId(msg.id);
                        setEditingMessageText(msg.text);
                      }}
                      className="hover:text-[var(--ab-text)] cursor-pointer"
                    >{tUi('board:chatNode.editReSend')}{' '}</button>
                    <button
                      type="button"
                      onClick={() =>
                        commitMessagesForActiveThread(messages.filter((m) => m.id !== msg.id))
                      }
                      className="hover:text-red-400 cursor-pointer"
                    >{tUi('board:chatNode.delete')}{' '}</button>
                  </div>
                )}

                {/* Assistant turn Export + Star Rating controls */}
                {msg.role === 'assistant' && msg.text.length > 20 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px] text-[var(--ab-muted)]">
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.text)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--ab-surface-elevated)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedId === msg.id ? tUi('board:auto.copied') : tUi('board:agentModals.copy')}
                    </button>
                    <button
                      type="button"
                      data-testid={`board-msg-add-card-${msg.id}`}
                      onClick={() => {
                        const msgIndex = messages.findIndex((m) => m.id === msg.id);
                        const precedingUserMsg =
                          msgIndex > 0
                            ? [...messages.slice(0, msgIndex)]
                                .reverse()
                                .find((m) => m.role === 'user')
                            : undefined;
                        const descriptiveTitle = deriveBoardCardTitleFromReply(
                          msg.text,
                          precedingUserMsg?.text,
                          board.title || 'Strategy Note'
                        );
                        onSpawnOutputCard({
                          title: descriptiveTitle,
                          content: msg.text,
                          outputFormat:
                            msg.toolMode === 'carousel'
                              ? 'carousel'
                              : msg.toolMode === 'hook-pack'
                                ? 'hooks'
                                : msg.toolMode === 'youtube-script'
                                  ? 'youtube-script'
                                  : 'short-script',
                          imageDataUrl: msg.imageDataUrl,
                          nearNode: node,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--ab-surface-elevated)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3" />{tUi('board:chatNode.card')}{' '}</button>
                    {(() => {
                      const extractedMindmap = extractStrategyNodesFromAssistantReply(
                        msg.text,
                        board.title || 'Strategy Map'
                      );
                      if (!extractedMindmap) return null;
                      return (
                        <button
                          type="button"
                          data-testid={`board-msg-add-nodes-${msg.id}`}
                          onClick={() => onSpawnMindmap(extractedMindmap, node)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#38bdf8]/12 border border-[#38bdf8]/35 text-[#7dd3fc] hover:bg-[#38bdf8]/20 cursor-pointer whitespace-nowrap font-medium"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{tUi('board:chatNode.addGeneratedNodesToBoard')}{extractedMindmap.branches.length})</span>
                        </button>
                      );
                    })()}
                    {!isMetaConfirmationMessage(msg.text) && (
                      <button
                        type="button"
                        onClick={() =>
                          onSaveToVault({
                            title:
                              msg.text.split('\n')[0].replace(/[*#]/g, '').slice(0, 80) ||
                              'Board Output',
                            content: msg.text,
                            kind:
                              msg.toolMode === 'carousel'
                                ? 'carousel'
                                : msg.toolMode === 'hook-pack'
                                  ? 'hook'
                                  : 'script',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--ab-surface-elevated)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap"
                      >
                        <BookmarkPlus className="w-3 h-3" />{tUi('board:chatNode.vault')}{' '}</button>
                    )}
                    {(() => {
                      const isMeta = isMetaConfirmationMessage(msg.text);
                      const resolvedForMsg = resolveScriptSourceFromMessages({
                        messages,
                        clickedMessageId: msg.id,
                        clickedMessageText: msg.text,
                        fallbackTitle: board.title || 'YouTuMax Script',
                      });
                      if (isMeta && !resolvedForMsg.sourceText.trim()) return null;
                      const isConvertingThis = sendingToScriptMsgId === msg.id;
                      return (
                        <button
                          type="button"
                          disabled={isConvertingThis}
                          data-testid={`board-msg-to-script-${msg.id}`}
                          onClick={async () => {
                            if (isConvertingThis) return;
                            setSendingToScriptMsgId(msg.id);
                            try {
                              const detectedFmt = detectProductionFormat({
                                manualOverride: node.chatProductionFormat || 'auto',
                                toolMode: msg.toolMode,
                                assistantDraft: resolvedForMsg.sourceText,
                                connectedContext: resolvedContext.contextPromptBlock,
                              });
                              const formatOverride =
                                node.chatProductionFormat && node.chatProductionFormat !== 'auto'
                                  ? mapProductionFormatToAgentFormat(node.chatProductionFormat, true)
                                  : undefined;
                              const typedScript = extractTypedScriptFromAssistantText({
                                text: resolvedForMsg.sourceText,
                                explicitFormat: formatOverride,
                                titleHint: resolvedForMsg.titleHint,
                              });
                              await onSendToScriptStudio(
                                typedScript.title || resolvedForMsg.titleHint,
                                resolvedForMsg.sourceText,
                                {
                                  conversationContext: resolvedForMsg.conversationContext,
                                  productionFormat: detectedFmt,
                                  typedScript,
                                  cameraGear,
                                }
                              );
                            } finally {
                              setSendingToScriptMsgId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--ab-surface-elevated)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap disabled:opacity-60"
                        >
                          {isConvertingThis ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Film className="w-3 h-3" />
                          )}
                          {isConvertingThis
                            ? 'Analyzing...'
                            : isMeta
                              ? tUi('board:auto.sendDraftToScript')
                              : tUi('board:videoDatabase.toScript')}
                        </button>
                      );
                    })()}
                    {!isMetaConfirmationMessage(msg.text) && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onSendToCarouselStudio(
                              msg.text.split('\n')[0].replace(/[*#]/g, '').slice(0, 80) ||
                                'YouTuMax Carousel',
                              msg.text
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--ab-surface-elevated)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap"
                        >
                          <Layers className="w-3 h-3" />{tUi('board:chatNode.toCarousel')}{' '}</button>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenRepurposeWithText(
                              msg.text.split('\n')[0].replace(/[*#]/g, '').slice(0, 80) ||
                                'Board Output',
                              msg.text
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--ab-surface-elevated)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap"
                        >
                          <Repeat2 className="w-3 h-3" />{tUi('board:chatNode.sendToRepurpose')}{' '}</button>
                      </>
                    )}
                    {onOpenTeleprompter && (
                      <button
                        type="button"
                        data-testid={`chat-teleprompter-btn-${msg.id}`}
                        onClick={() =>
                          onOpenTeleprompter(
                            msg.text.split('\n')[0].replace(/[*#]/g, '').slice(0, 80) ||
                              'Teleprompter Script',
                            msg.text
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--ab-surface-elevated)] text-sky-400 cursor-pointer whitespace-nowrap"
                      >
                        <Radio className="w-3 h-3" />{tUi('board:chatNode.recordTeleprompter')}{' '}</button>
                    )}

                    {/* 1-5 Star Quality Rating */}
                    <div className="inline-flex items-center gap-0.5 ml-1">
                      {[1, 2, 3, 4, 5].map((starVal) => (
                        <button
                          key={starVal}
                          type="button"
                          aria-label={tUi('board:auto.rateResponseStars', { v1: starVal })}
                          onClick={() =>
                            commitMessagesForActiveThread(
                              messages.map((m) =>
                                m.id === msg.id ? { ...m, rating: starVal } : m
                              )
                            )
                          }
                          className="p-0.5 cursor-pointer"
                        >
                          <Star
                            className={`w-3 h-3 ${
                              (msg.rating || 0) >= starVal
                                ? 'fill-sky-400 text-sky-400'
                                : 'text-slate-600 hover:text-sky-300'
                            }`}
                          />
                        </button>
                      ))}
                    </div>

                    {messages.length > 1 && (
                      <button
                        type="button"
                        title={tUi('board:chatNode.deleteThisMessage')}
                        onClick={() =>
                          commitMessagesForActiveThread(messages.filter((m) => m.id !== msg.id))
                        }
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-red-500/15 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {isSending && (
            <div className="flex items-center gap-2 text-xs text-[var(--ab-muted)] py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ab-accent)]" />
              <span>{tUi('board:chatNode.synthesizingActiveSources', { count: resolvedContext.sources.length })}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-400"
            >
              {errorMsg}
            </div>
          )}
        </div>
      </div>

      {/* Inline Tool Chips + Pre-Send Token Meter + Composer */}
      <div
        className="relative border-t border-[var(--ab-border)] px-3.5 pt-2 pb-2.5 rounded-b-2xl"
        style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
      >
        {/* Slash / Mention Popover */}
        {activeTrigger?.type === 'slash' && slashCandidates.length > 0 && (
          <div
            data-testid="slash-prompt-menu"
            className="absolute left-3.5 right-3.5 bottom-full mb-2 rounded-xl border border-[var(--ab-border)] shadow-2xl overflow-hidden z-50"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--ab-muted)] border-b border-[var(--ab-border)] flex items-center justify-between">
              <span>{tUi('board:chatNode.slashPrompts')}</span>
              <span>{tUi('board:chatNode.enterToInsert')}</span>
            </div>
            <div className="max-h-56 overflow-y-auto">
              {slashCandidates.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleApplySlash(item)}
                  className={`w-full text-left px-3 py-2 flex items-start justify-between gap-2 text-xs cursor-pointer transition-colors ${
                    idx === popoverIndex % slashCandidates.length
                      ? 'bg-[var(--ab-accent-soft)] text-[var(--ab-text)]'
                      : 'hover:bg-[var(--ab-surface-elevated)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-1.5">
                      <span className="font-mono text-[var(--ab-accent)]">{item.command}</span>
                      <span className="truncate">{item.label}</span>
                    </div>
                    <div className="text-[11px] text-[var(--ab-muted)] truncate">
                      {item.description}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTrigger?.type === 'mention' && (
          <CategorizedMentionMenu
            filtered={filteredMentions}
            activeSubType={mentionSubType}
            highlightIndex={popoverIndex}
            onSelectCategory={(catId) => {
              setMentionCategory(catId);
              setMentionSubType(null);
              setPopoverIndex(0);
              requestAnimationFrame(() => textareaRef.current?.focus());
            }}
            onBackToCategories={() => {
              setMentionCategory(null);
              setMentionSubType(null);
              setPopoverIndex(0);
              requestAnimationFrame(() => textareaRef.current?.focus());
            }}
            onSelectSubType={(st) => {
              setMentionSubType(st);
              setPopoverIndex(0);
              requestAnimationFrame(() => textareaRef.current?.focus());
            }}
            onSelectItem={(item) => handleApplyMention(item.insertToken)}
          />
        )}

        {/* Tool Selector Strip — Click & Drag Left/Right to Swipe All Options */}
        <div
          className="relative flex items-center pb-2"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {toolScrollHints.left && (
            <button
              type="button"
              aria-label={tUi('board:chatNode.scrollChatOptionsLeft')}
              data-testid="ai-chat-tools-scroll-left"
              onClick={() => {
                toolStripRef.current?.scrollBy({ left: -160, behavior: 'smooth' });
              }}
              className="absolute left-0 top-0 bottom-2 z-10 w-6 flex items-center justify-center rounded-l-lg border border-[var(--ab-border)] text-[var(--ab-text)] shadow-md cursor-pointer"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}
          <div
            ref={toolStripRef}
            data-testid="ai-chat-tool-strip"
            title={tUi('board:chatNode.clickAndDragLeftRightOr')}
            onScroll={syncToolScrollHints}
            onWheel={(e) => {
              const el = toolStripRef.current;
              if (!el) return;
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.stopPropagation();
                el.scrollLeft += e.deltaY;
                syncToolScrollHints();
              }
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              const el = toolStripRef.current;
              if (!el) return;
              toolDragRef.current = {
                isDown: true,
                pointerId: e.pointerId,
                startX: e.clientX,
                startScrollLeft: el.scrollLeft,
                didDrag: false,
              };
              try {
                el.setPointerCapture(e.pointerId);
              } catch {
                // ignore if unsupported
              }
            }}
            onPointerMove={(e) => {
              const drag = toolDragRef.current;
              const el = toolStripRef.current;
              if (!drag.isDown || !el) return;
              e.stopPropagation();
              const dx = e.clientX - drag.startX;
              if (!drag.didDrag && Math.abs(dx) > 5) {
                drag.didDrag = true;
                setIsDraggingTools(true);
              }
              if (drag.didDrag) {
                el.scrollLeft = drag.startScrollLeft - dx;
                syncToolScrollHints();
              }
            }}
            onPointerUp={(e) => {
              const drag = toolDragRef.current;
              const el = toolStripRef.current;
              if (drag.pointerId !== null && el) {
                try {
                  el.releasePointerCapture(drag.pointerId);
                } catch {
                  // ignore
                }
              }
              drag.isDown = false;
              drag.pointerId = null;
              if (isDraggingTools) {
                setIsDraggingTools(false);
              }
              // Keep didDrag flag briefly so click event fired immediately after mouseup does not accidentally toggle a chip
              window.setTimeout(() => {
                toolDragRef.current.didDrag = false;
              }, 40);
            }}
            onPointerCancel={() => {
              toolDragRef.current.isDown = false;
              toolDragRef.current.pointerId = null;
              toolDragRef.current.didDrag = false;
              setIsDraggingTools(false);
            }}
            className={`flex items-center gap-1 overflow-x-auto no-scrollbar select-none w-full ${
              isDraggingTools ? 'cursor-grabbing' : 'cursor-grab'
            } ${toolScrollHints.left ? 'pl-7' : ''} ${toolScrollHints.right ? 'pr-7' : ''}`}
            style={{ touchAction: 'pan-x' }}
          >
            {TOOL_CHIPS.map((chip) => {
              const Icon = chip.icon;
              const active = activeTool === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  draggable={false}
                  onClick={() => {
                    if (toolDragRef.current.didDrag) return;
                    setActiveTool((cur) => (cur === chip.id ? 'chat' : chip.id));
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    isDraggingTools ? 'cursor-grabbing' : 'cursor-pointer'
                  } ${
                    active
                      ? 'border-[var(--ab-accent)] text-white'
                      : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                  }`}
                  style={
                    active
                      ? { backgroundColor: 'var(--ab-accent)' }
                      : { backgroundColor: 'var(--ab-surface)' }
                  }
                >
                  <Icon className="w-3 h-3 pointer-events-none" />
                  {tUi(`board:chatNode.tools.${chip.id}`)}
                </button>
              );
            })}
          </div>
          {toolScrollHints.right && (
            <button
              type="button"
              aria-label={tUi('board:chatNode.scrollChatOptionsRight')}
              data-testid="ai-chat-tools-scroll-right"
              onClick={() => {
                toolStripRef.current?.scrollBy({ left: 160, behavior: 'smooth' });
              }}
              className="absolute right-0 top-0 bottom-2 z-10 w-6 flex items-center justify-center rounded-r-lg border border-[var(--ab-border)] text-[var(--ab-text)] shadow-md cursor-pointer"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Attached Image Preview */}
        {attachmentImageDataUrl && (
          <div className="mb-2 flex items-center gap-2 rounded-lg border border-[var(--ab-border)] p-1.5 bg-[var(--ab-surface)]">
            <img
              src={attachmentImageDataUrl}
              alt={tUi('board:chatNode.attachedImageForMultimodalAnalysis')}
              className="w-10 h-10 rounded object-cover"
            />
            <span className="text-[11px] text-[var(--ab-muted)] flex-1">{tUi('board:chatNode.imageAttachedForVisualAnalysis')}{' '}</span>
            <button
              type="button"
              onClick={() => setAttachmentImageDataUrl(null)}
              className="p-1 text-[var(--ab-muted)] hover:text-red-400"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Input Row (Single-Input Rule: collapses when swipeable AI Agent panel is open) */}
        {suppressComposer ? (
          <div
            data-testid="ai-board-chat-suppressed-composer"
            className="flex items-center justify-between gap-2 rounded-xl border border-[#222B35] bg-[#0B0E11]/85 px-3 py-2 text-xs text-[#8D99A6]"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" />
              <span className="truncate">{tUi('board:chatNode.aiAgentPanelActiveTypePrompts')}</span>
            </span>
            {onFocusCopilot && (
              <button
                type="button"
                onClick={onFocusCopilot}
                className="px-2 py-0.5 rounded-md border border-[#38bdf8]/40 bg-[#38bdf8]/10 text-[#38bdf8] text-[11px] font-semibold hover:bg-[#38bdf8]/20 cursor-pointer shrink-0 active:scale-[0.97]"
              >{tUi('board:chatNode.switchHere')}{' '}</button>
            )}
          </div>
        ) : (
        <div
          className="flex items-end gap-2 rounded-xl border border-[var(--ab-border)] px-2.5 py-2 focus-within:border-[var(--ab-accent)]"
          style={{ backgroundColor: 'var(--ab-surface)' }}
        >
          <button
            type="button"
            title={tUi('board:chatNode.attachImageScreenshotForGeminiVision')}
            aria-label={tUi('board:chatNode.attachImageToChat')}
            onClick={() => attachInputRef.current?.click()}
            className="w-8 h-8 rounded-lg flex items-center justify-center border border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)] shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="ai-board-chat-mic-btn"
            title={
              isRecordingVoice
                ? tUi('board:auto.listeningClickToStopRecording')
                : tUi('board:auto.speakPromptDirectlyIntoAi')
            }
            aria-label={tUi('board:chatNode.voicePromptDictation')}
            onClick={() => {
              if (isRecordingVoice) {
                try {
                  speechRecRef.current?.stop?.();
                } catch {
                  // ignore
                }
                setIsRecordingVoice(false);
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
                const samplePrompt =
                  'Synthesize all my wired groups (My Business, My Voice, Hooks, New Video Ideas, Expert Brain, Inspiration) into a 45s cinematic script.';
                setDraft(samplePrompt);
                textareaRef.current?.focus();
                return;
              }
              try {
                const rec = new SpeechRec();
                rec.continuous = false;
                rec.interimResults = settings.showTranscriptRecording;
                rec.lang = getIntlLocale(uiLanguage);
                let latestTranscript = '';
                rec.onresult = (ev) => {
                  let text = '';
                  for (let i = 0; i < ev.results.length; i++) {
                    text += ev.results[i][0]?.transcript || '';
                  }
                  latestTranscript = text.trim();
                  if (settings.showTranscriptRecording && latestTranscript) {
                    setDraft(latestTranscript);
                  }
                };
                rec.onerror = () => setIsRecordingVoice(false);
                rec.onend = () => {
                  setIsRecordingVoice(false);
                  if (latestTranscript) {
                    setDraft(latestTranscript);
                    if (settings.autoSendRecording) {
                      void handleSend(latestTranscript);
                    }
                  }
                };
                speechRecRef.current = rec;
                setIsRecordingVoice(true);
                rec.start();
              } catch {
                setIsRecordingVoice(false);
              }
            }}
            className={`w-8 h-8 rounded-lg flex items-center justify-center border shrink-0 cursor-pointer transition-colors ${
              isRecordingVoice
                ? 'border-red-500 bg-red-500/20 text-red-400 animate-pulse'
                : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
            }`}
          >
            {isRecordingVoice ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>

          <AutoResizeTextarea
            ref={textareaRef}
            data-testid="ai-board-chat-input"
            rows={2}
            minHeight={52}
            maxHeight={160}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setCaretPos(e.target.selectionStart ?? e.target.value.length);
              setPopoverIndex(0);
            }}
            onClick={(e) =>
              setCaretPos((e.target as HTMLTextAreaElement).selectionStart ?? draft.length)
            }
            onKeyUp={(e) =>
              setCaretPos((e.target as HTMLTextAreaElement).selectionStart ?? draft.length)
            }
            onKeyDown={handleKeyDown}
            placeholder={tUi('board:chatNode.askAiAgentWithWiredSources')}
            className="flex-1 resize-none whitespace-pre-wrap break-words overflow-x-hidden bg-transparent text-base sm:text-[13px] leading-snug text-[var(--ab-text)] placeholder:text-[var(--ab-muted)] focus:outline-none"
          />
          <button
            type="button"
            disabled={isSending || !draft.trim()}
            onClick={() => void handleSend()}
            aria-label={tUi('board:chatNode.sendMessageToAiAgent')}
            className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center text-white shrink-0 transition-opacity disabled:opacity-40 cursor-pointer active:scale-[0.97]"
            style={{ backgroundColor: 'var(--ab-accent)' }}
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ArrowUp className="w-4 h-4" />
            )}
          </button>
        </div>
        )}

        {/* Bottom Helper Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5 text-[10px] font-mono text-[var(--ab-muted)]">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                const next = draft ? `${draft} /` : '/';
                setDraft(next);
                setCaretPos(next.length);
                textareaRef.current?.focus();
              }}
              className="inline-flex items-center gap-1 py-0.5 hover:text-[var(--ab-text)] cursor-pointer"
            >
              <Wand2 className="w-3 h-3" />{' '}{tUi('board:chatNode.prompts')}{' '}</button>
            <button
              type="button"
              onClick={() => {
                const next = draft ? `${draft} @` : '@';
                setDraft(next);
                setCaretPos(next.length);
                textareaRef.current?.focus();
              }}
              className="inline-flex items-center gap-1 py-0.5 hover:text-[var(--ab-text)] cursor-pointer"
            >
              <Sparkles className="w-3 h-3" /> {tUi('board:auto.sources')} </button>
            {onCreateReadyPostFromChat && (
              <button
                type="button"
                data-testid="chat-done-ready-post-btn"
                title={tUi('board:chatNode.markDoneAndCreateAReady')}
                onClick={() => void handleSend('/done')}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 cursor-pointer font-semibold"
              >
                <Check className="w-2.5 h-2.5" />{' '}{tUi('board:chatNode.doneReadyPost')}{' '}</button>
            )}
            {settings.soundMoreHuman && (
              <span className="text-emerald-400">{tUi('board:chatNode.humanized')}</span>
            )}
          </div>
          <span className="tabular-nums">
            {tUi('board:chatNode.activeSourcesCount', { count: resolvedContext.sources.length })}
            {resolvedContext.pausedCount > 0 ? ` · ${resolvedContext.pausedCount} paused` : ''}
          </span>
        </div>
      </div>

      {/* Bottom-right resize handle (desktop canvas only) */}
      {!mobileFullScreen && !isFullscreen && (
        <div
          onPointerDown={onStartResize}
          title={tUi('board:chatNode.resizeChatCard')}
          className="absolute right-1 bottom-1 w-4 h-4 cursor-nwse-resize opacity-40 hover:opacity-100 flex items-end justify-end p-0.5"
        >
          <div className="w-2.5 h-2.5 border-r-2 border-b-2 border-[var(--ab-muted)] rounded-br-sm" />
        </div>
      )}
    </div>
  );
};
