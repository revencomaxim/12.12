import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LinkToAgentButton } from './LinkToAgentButton';
import { ObsidianSelect } from './ObsidianSelect';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Archive,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  Download,
  FilePlus2,
  FileText,
  Film,
  Flame,
  FolderPlus,
  GitBranch,
  Globe,
  GripHorizontal,
  GripVertical,
  Hand,
  Image as ImageIcon,
  Keyboard,
  LayoutGrid,
  LayoutTemplate,
  Layers,
  Link2,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Mic,
  Minimize2,
  MousePointer2,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pause,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Repeat2,
  Rows2,
  Scan,
  Search,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { AnchoredPopover, OverlayPortal, useDismissAllPopovers, useOverlay } from './OverlayPortal';
import { CircularProgressRing } from './CircularAnalyzingBadge';
import { LAYER_CLASS } from '../utils/layerScale';
import {
  computeClampedDockPosition,
  DEFAULT_GUIDED_DOCK_LAYOUT,
  GuidedDockLayout,
  LS_GUIDED_DOCK_LAYOUT,
  sanitizeGuidedDockLayout,
} from '../utils/guidedDockUtils';
import {
  AiBoard,
  AiBoardCardAttachment,
  AiBoardEdge,
  AiBoardGroup,
  AiBoardNode,
  AiCustomSkill,
  AnnotationStyle,
  BoardChatToolMode,
  BoardThemeMode,
  BrandProfile,
  CopilotSelectedContext,
  GuidedNextStepSuggestion,
  ImageEditorConfig,
  MindmapStructure,
  ReadyProjectPayload,
  ReferenceVideoItem,
  SlashPromptItem,
  SocialPlatform,
  UrlIngestMode,
} from '../types/aiBoard';
import type { ProductionFormat } from '../types/script';
import type { TypedAgentScriptPayload } from '../utils/agentScriptPipelineUtils';
import {
  buildReadyProjectDisplayText,
  formatReadyPostPillSummary,
} from '../utils/productionFormatUtils';
import { stripChatMarkdown } from '../utils/chatToScriptUtils';
import {
  DEFAULT_BOARD_VIEWPORT,
  BOARD_GROUP_PAD_X,
  BOARD_GROUP_PAD_TOP,
  BOARD_STANDARD_CARD_WIDTH,
  BOARD_ZONE_GAP_X,
  addNoteToGroup,
  appendGuidedStepToBoard,
  autoArrangeAiBoard,
  buildImageConceptSvgDataUrl,
  buildMindmapNodesAndEdges,
  computeAutoCardHeight,
  computeBoardFitViewport,
  ensureBoardDesktopSafeViewport,
  ensureBoardTopClearanceViewport,
  hasExceededDragThreshold,
  computeCanvasRenderEdges,
  computeMarqueeSelectedNodeIds,
  duplicateBoardNode,
  exportBoardToMarkdown,
  extractPlatformFromUrl,
  filterBoardNodesByQuery,
  findDropTargetGroup,
  forkChatNode,
  getBoardNodeVisualHeight,
  getGroupMemberNodeIds,
  getNextGuidedBoardStep,
  recalculateGroupBounds,
  reflowGroupAndMembers,
  resolveCardOverlapAndReflow,
  resolveVideoEmbedInfo,
  snapCardIntoGroup,
  spawnReadyPostNodeFromChat,
  toggleEdgePausedState,
  ungroupNodes,
  wireAllBoardSourcesToChat,
} from '../utils/aiBoardUtils';
import { findCollisionFreePosition } from '../utils/boardImportUtils';
import {
  loadCanvasToolsSize,
  saveCanvasToolsSize,
  toggleCanvasToolsSize,
  type CanvasToolsSize,
} from '../utils/canvasToolbarUtils';
import { aiFetch } from '../utils/aiClientUtils';
import {
  compressVideoFileForBoard,
  loadCompressedMediaBlobUrl,
  saveCompressedMediaBlob,
  type VideoCompressionPreset,
} from '../utils/mediaCompressionUtils';
import type { RightDockPanelKind } from './AgentDiscoveryPanels';
import { AiBoardChatNode } from './AiBoardChatNode';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils';
import type { UpdatedBrainPreferencesPayload } from '../constants/brainPreferences';
import {
  AiBoardMobileSegmentedBar,
  AiBoardMobileView,
  MobileBoardTab,
} from './AiBoardMobileView';
import type { WorkspaceMentionItem } from '../utils/workspaceMentionsUtils';
import {
  SETUP_GROUP_META,
  formatSceneRangeBadge,
} from '../utils/visualBlueprintUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getIntlLocale } from '../i18n/formatters';
import {
  filterNonDuplicateHighlights,
  sanitizeObsidianBoardAccentColor,
} from '../utils/qaWave3Helpers';

interface AiBoardCanvasProps {
  board: AiBoard;
  brands: BrandProfile[];
  activeBrand: BrandProfile;
  themeMode?: BoardThemeMode;
  onChangeThemeMode?: (mode: BoardThemeMode) => void;
  isBoardFullscreen?: boolean;
  customPrompts?: SlashPromptItem[];
  pinnedPromptIds?: string[];
  ultraEcoMode: boolean;
  pendingPrompt?: { text: string; toolMode?: BoardChatToolMode; id: number } | null;
  onConsumePendingPrompt?: () => void;
  onChangeBoard: (updater: (prev: AiBoard) => AiBoard, options?: { immediate?: boolean }) => void;
  onSaveToVault: (params: {
    title: string;
    content: string;
    kind: 'video' | 'hook' | 'script' | 'carousel' | 'note' | 'group';
    sourceUrl?: string;
    platform?: AiBoardNode['platform'];
  }) => void;
  onSaveAsTemplate?: () => void;
  onNotify?: (msg: string) => void;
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
  onDropVideoOnBoard?: (video: ReferenceVideoItem, openChat?: boolean) => void;
  onSelectCopilotContext?: (ctx: CopilotSelectedContext) => void;
  onSelectedNodeIdsChange?: (ids: string[]) => void;
  activeRightPanel?: RightDockPanelKind | null;
  onToggleRightPanel?: (panel: RightDockPanelKind) => void;
  onOpenApiModal?: (chatNodeId: string) => void;
  onOpenShortcuts?: () => void;
  focusNodeRequest?: { nodeId: string; id: number } | null;
  onConsumeFocusNode?: () => void;
  copilotOpen?: boolean;
  onToggleCopilot?: () => void;
  customSkills?: AiCustomSkill[];
  activeSkillId?: string | null;
  onSelectSkill?: (skillId: string | null) => void;
  onOpenSkillTrainer?: () => void;
  onOpenTeleprompter?: (title: string, content: string) => void;
  onAskCopilotAboutBlueprint?: (node: AiBoardNode) => void;
  workspaceMentionCatalog?: WorkspaceMentionItem[];
  cameraGear?: string;
  onStartFilmingFromReadyPost?: (readyProject: ReadyProjectPayload) => void;
  layoutActionRequest?: { type: 'tidy' | 'fit'; id: number } | null;
  onConsumeLayoutAction?: () => void;
  externalMobileTabRequest?: { tab: MobileBoardTab; id: number } | null;
  onConsumeExternalMobileTabRequest?: () => void;
  embeddedAgentChat?: React.ReactNode;
  usingEmbeddedAgentPane?: boolean;
  onFocusEmbeddedAgent?: () => void;
  onRetryInspirationAnalysis?: () => void;
  externalSearchToggleRequest?: number;
  onOpenMobileLibrary?: () => void;
  bottomLeftSlot?: React.ReactNode;
  bottomRightSlot?: React.ReactNode;
  activeProfileId?: string;
  activeProfileName?: string;
  activePersonalization?: CreatorPersonalization | null;
  creatorMemory?: CreatorMemoryStore | null;
  onApplyBrainPreferencesUpdate?: (
    profileId: string,
    updated: UpdatedBrainPreferencesPayload
  ) => void;
}

type InteractionMode = 'select' | 'pan';

interface ActiveWireDraft {
  sourceId: string;
  sourceType: 'node' | 'group';
  sourceLabel: string;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface MarqueeDraft {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

const CARD_ACCENT_SWATCHES = ['#38bdf8', '#8E95A0', '#2BB3C0', '#10B981', '#EC4899', '#6366F1'];
const GROUP_EMOJIS = ['💡', '💼', '🎙️', '🎬', '🧠', '⚡'];
const CHANNELS: SocialPlatform[] = ['instagram', 'tiktok', 'youtube', 'linkedin', 'facebook', 'x'];

function renderBoardInlineMarkdown(text: string): React.ReactNode {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[var(--ab-text)]">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="px-1 py-0.5 rounded bg-white/[0.06] font-mono text-[11px] text-[#38bdf8]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return (
        <em key={i} className="italic opacity-90">
          {tok.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

const BoardCardMarkdownBody: React.FC<{
  content: string;
  placeholder: string;
  expanded: boolean;
  onToggleExpand: () => void;
  onEnterEdit: () => void;
}> = ({ content, placeholder, expanded, onToggleExpand, onEnterEdit }) => {
  const { t: tUi } = useLanguage();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [hasOverflow, setHasOverflow] = useState(false);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const isLong = el.scrollHeight > 194 || content.length > 440 || content.split('\n').length > 9;
    setHasOverflow(isLong);
  }, [content, expanded]);

  const trimmed = (content || '').trim();
  if (!trimmed) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onEnterEdit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onEnterEdit();
          }
        }}
        className="text-xs leading-relaxed text-[var(--ab-muted)] py-1 cursor-text select-text rounded hover:bg-white/[0.02] px-1 -mx-1"
      >
        {placeholder}
      </div>
    );
  }

  const lines = trimmed.replace(/\r\n/g, '\n').split('\n');

  return (
    <div className="space-y-1.5">
      <div
        ref={bodyRef}
        onClick={onEnterEdit}
        title={tUi('board:canvas.clickToEditNote')}
        className={`text-xs leading-relaxed text-[var(--ab-text)]/90 space-y-1 cursor-text select-text rounded px-1 -mx-1 py-0.5 hover:bg-white/[0.02] ${
          expanded ? '' : 'max-h-[190px] overflow-y-auto pr-1'
        }`}
      >
        {lines.map((line, idx) => {
          const t = line.trim();
          if (!t) return <div key={idx} className="h-1" />;
          const headingMatch = t.match(/^#{1,4}\s+(.+)$/);
          if (headingMatch) {
            return (
              <div key={idx} className="font-semibold text-[12px] text-[var(--ab-text)] pt-0.5">
                {renderBoardInlineMarkdown(headingMatch[1])}
              </div>
            );
          }
          const bulletMatch = t.match(/^(?:[*•-]|(\d+)[.)])\s+(.+)$/);
          if (bulletMatch) {
            return (
              <div key={idx} className="flex items-start gap-1.5 pl-0.5">
                <span className="text-[#38bdf8] shrink-0 font-mono text-[10px] mt-[2px]">
                  {bulletMatch[1] ? `${bulletMatch[1]}.` : '•'}
                </span>
                <span className="min-w-0 flex-1">{renderBoardInlineMarkdown(bulletMatch[2])}</span>
              </div>
            );
          }
          return (
            <p key={idx} className="break-words">
              {renderBoardInlineMarkdown(t)}
            </p>
          );
        })}
      </div>
      {(hasOverflow || expanded) && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand();
          }}
          className="text-[11px] font-medium text-[#38bdf8] hover:underline cursor-pointer"
        >
          {expanded ? tUi('board:auto.showLess') : tUi('board:auto.showMore')}
        </button>
      )}
    </div>
  );
};

interface BoardAutoTextareaProps {
  value: string;
  placeholder?: string;
  ariaLabel?: string;
  minTextHeight: number;
  currentCardHeight: number;
  chromeHeight: number;
  minCardHeight?: number;
  onChangeText: (nextText: string) => void;
  onExpandCardHeight: (nextCardHeight: number) => void;
  className?: string;
  style?: React.CSSProperties;
  autoFocus?: boolean;
  onBlur?: () => void;
}

const BoardAutoTextarea: React.FC<BoardAutoTextareaProps> = ({
  value,
  placeholder,
  ariaLabel,
  minTextHeight,
  currentCardHeight,
  chromeHeight,
  minCardHeight = 160,
  onChangeText,
  onExpandCardHeight,
  className = '',
  style,
  autoFocus,
  onBlur,
}) => {
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const expandCallbackRef = useRef(onExpandCardHeight);
  expandCallbackRef.current = onExpandCardHeight;

  useLayoutEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const scrollH = el.scrollHeight;
    const textH = Math.max(minTextHeight, Math.min(960, scrollH));
    el.style.height = `${textH}px`;
    el.style.overflowY = scrollH > 960 ? 'auto' : 'hidden';

    const neededCardH = computeAutoCardHeight({
      currentHeight: currentCardHeight,
      textScrollHeight: scrollH,
      chromeHeight,
      minHeight: minCardHeight,
      maxHeight: 1400,
    });
    if (neededCardH > currentCardHeight + 2) {
      expandCallbackRef.current(neededCardH);
    }
  }, [value, currentCardHeight, chromeHeight, minTextHeight, minCardHeight]);

  return (
    <textarea
      ref={taRef}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      value={value}
      onBlur={onBlur}
      onChange={(e) => onChangeText(e.target.value)}
      placeholder={placeholder}
      style={style}
      className={`w-full shrink-0 resize-none overflow-x-hidden ${className}`}
    />
  );
};

export const AiBoardCanvas: React.FC<AiBoardCanvasProps> = ({
  board,
  brands,
  activeBrand,
  themeMode = 'dark',
  onChangeThemeMode,
  isBoardFullscreen = false,
  customPrompts = [],
  pinnedPromptIds = [],
  ultraEcoMode,
  pendingPrompt = null,
  onConsumePendingPrompt,
  onChangeBoard,
  onSaveToVault,
  onSaveAsTemplate,
  onNotify,
  onSendToScriptStudio,
  onSendToCarouselStudio,
  onOpenRepurposeWithText,
  onDropVideoOnBoard,
  onSelectCopilotContext,
  activeRightPanel = null,
  onToggleRightPanel,
  onOpenApiModal,
  onOpenShortcuts,
  focusNodeRequest = null,
  onConsumeFocusNode,
  copilotOpen = false,
  onToggleCopilot,
  customSkills = [],
  activeSkillId = null,
  onSelectSkill,
  onOpenSkillTrainer,
  onOpenTeleprompter,
  onAskCopilotAboutBlueprint,
  workspaceMentionCatalog,
  cameraGear,
  onStartFilmingFromReadyPost,
  onSelectedNodeIdsChange,
  layoutActionRequest = null,
  onConsumeLayoutAction,
  externalMobileTabRequest = null,
  onConsumeExternalMobileTabRequest,
  embeddedAgentChat,
  usingEmbeddedAgentPane = false,
  onFocusEmbeddedAgent,
  onRetryInspirationAnalysis,
  externalSearchToggleRequest = 0,
  onOpenMobileLibrary,
  bottomLeftSlot,
  bottomRightSlot,
  activeProfileId,
  activeProfileName,
  activePersonalization,
  creatorMemory,
  onApplyBrainPreferencesUpdate,
}) => {
  useRequireNamespace('board');
  const { t: tUi, language: uiLanguage } = useLanguage();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const cardAttachInputRef = useRef<HTMLInputElement | null>(null);
  const pendingAttachNodeIdRef = useRef<string | null>(null);
  const pendingTargetGroupIdRef = useRef<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement | null>(null);
  const searchAnchorRef = useRef<HTMLDivElement | null>(null);
  const activeEmojiAnchorRef = useRef<HTMLButtonElement | null>(null);
  const dismissAllPopovers = useDismissAllPopovers();

  const [mobileTab, setMobileTab] = useState<MobileBoardTab>(
    () => externalMobileTabRequest?.tab ?? 'canvas'
  );
  const lastMobileTabRequestIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!externalMobileTabRequest) return;
    if (lastMobileTabRequestIdRef.current === externalMobileTabRequest.id) return;
    lastMobileTabRequestIdRef.current = externalMobileTabRequest.id;
    setMobileTab(externalMobileTabRequest.tab);
    onConsumeExternalMobileTabRequest?.();
  }, [externalMobileTabRequest, onConsumeExternalMobileTabRequest]);
  const [mode, setMode] = useState<InteractionMode>('select');
  const [toolsSize, setToolsSize] = useState<CanvasToolsSize>(() => loadCanvasToolsSize());
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const moreToolsRef = useRef<HTMLDivElement | null>(null);
  const [guidedDockExpanded, setGuidedDockExpanded] = useState<boolean>(false);
  const desktopToolbarWrapperRef = useRef<HTMLDivElement | null>(null);
  const isLightTheme = themeMode === 'light';
  const canvasGlassClass = isLightTheme
    ? 'bg-white/90 backdrop-blur-xl border-slate-900/12 text-slate-900 shadow-[0_14px_34px_rgba(15,23,42,0.12)]'
    : 'bg-[#0D1016]/88 backdrop-blur-xl border-white/[0.09] text-[#F8FAFC] shadow-[0_14px_40px_rgba(0,0,0,0.6)]';
  const handleToggleToolsSize = () => {
    setToolsSize((prev) => {
      const next = toggleCanvasToolsSize(prev);
      saveCanvasToolsSize(next);
      return next;
    });
  };
  useEffect(() => {
    if (!moreToolsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (moreToolsRef.current && !moreToolsRef.current.contains(e.target as Node)) {
        setMoreToolsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreToolsOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreToolsOpen]);
  const [spacePressed, setSpacePressed] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [focusedGroupId, setFocusedGroupId] = useState<string | null>(null);
  const [marqueeDraft, setMarqueeDraft] = useState<MarqueeDraft | null>(null);
  const [playingNodeId, setPlayingNodeId] = useState<string | null>(null);
  const [wireDraft, setWireDraft] = useState<ActiveWireDraft | null>(null);
  const [generatingChatIds, setGeneratingChatIds] = useState<Record<string, boolean>>({});
  const [fullscreenNodeId, setFullscreenNodeId] = useState<string | null>(null);
  const [editingAnnotationId, setEditingAnnotationId] = useState<string | null>(null);
  const [editingReadyPostIds, setEditingReadyPostIds] = useState<Record<string, boolean>>({});
  const [copiedReadyPostId, setCopiedReadyPostId] = useState<string | null>(null);
  const [editingNoteNodeIds, setEditingNoteNodeIds] = useState<Record<string, boolean>>({});
  const [expandedNoteNodeIds, setExpandedNoteNodeIds] = useState<Record<string, boolean>>({});
  const [hoveredDropGroupId, setHoveredDropGroupId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [hoveredSourceKey, setHoveredSourceKey] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    nodeId: string;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [groupEmojiOpenId, setGroupEmojiOpenId] = useState<string | null>(null);

  const cardDomNodesRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const measuredNodeHeightsRef = useRef<Record<string, number>>({});
  const manuallyResizedNodeIdsRef = useRef<Set<string>>(new Set());
  const resizeBatchRafRef = useRef<number | null>(null);
  const pendingMeasuredRef = useRef<Record<string, number>>({});
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const latestBoardRef = useRef(board);
  latestBoardRef.current = board;
  const onChangeBoardRef = useRef(onChangeBoard);
  onChangeBoardRef.current = onChangeBoard;

  // Undo / Redo history (scoped per board.id)
  const [undoStack, setUndoStack] = useState<AiBoard[]>([]);
  const [redoStack, setRedoStack] = useState<AiBoard[]>([]);
  const lastBoardIdRef = useRef<string>(board.id);

  useEffect(() => {
    if (!onSelectedNodeIdsChange) return;
    const merged = Array.from(
      new Set([
        ...selectedNodeIds,
        ...(selectedNodeId ? [selectedNodeId] : []),
      ])
    ).filter((id) => board.nodes.some((n) => n.id === id));
    onSelectedNodeIdsChange(merged);
  }, [selectedNodeIds, selectedNodeId, board.nodes, onSelectedNodeIdsChange]);

  useEffect(() => {
    if (lastBoardIdRef.current !== board.id) {
      lastBoardIdRef.current = board.id;
      setUndoStack([]);
      setRedoStack([]);
      setSelectedNodeId(null);
      setSelectedNodeIds([]);
      setFocusedNodeId(null);
      setSelectedGroupId(null);
      setFocusedGroupId(null);
      setPlayingNodeId(null);
      setWireDraft(null);
      setFullscreenNodeId(null);
      setContextMenu(null);
      setEditingNoteNodeIds({});
      setExpandedNoteNodeIds({});
      setHoveredDropGroupId(null);
      setHoveredEdgeId(null);
      setHoveredSourceKey(null);
      measuredNodeHeightsRef.current = {};
      manuallyResizedNodeIdsRef.current.clear();
    }
  }, [board.id]);

  // Real-time batched ResizeObserver so parent Group bounds never clip child cards
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLDivElement;
        const nodeId = el.dataset.nodeId;
        if (!nodeId) continue;
        const measuredH = Math.round(el.offsetHeight);
        if (measuredH >= 40) {
          pendingMeasuredRef.current[nodeId] = measuredH;
        }
      }
      if (resizeBatchRafRef.current !== null) return;
      resizeBatchRafRef.current = window.requestAnimationFrame(() => {
        resizeBatchRafRef.current = null;
        if (dragNodeRef.current || resizeRef.current) return;
        const batch = pendingMeasuredRef.current;
        pendingMeasuredRef.current = {};
        const curBoard = latestBoardRef.current;
        const nodeMap = new Map(curBoard.nodes.map((n) => [n.id, n]));
        const changedIds: string[] = [];

        for (const [nodeId, nextH] of Object.entries(batch)) {
          const curNode = nodeMap.get(nodeId);
          if (!curNode || curNode.kind === 'chat' || curNode.kind === 'annotation' || curNode.collapsed) {
            continue;
          }
          const prevMeasured = measuredNodeHeightsRef.current[nodeId] ?? curNode.height;
          if (Math.abs(prevMeasured - nextH) > 3 || Math.abs((curNode.height || 180) - nextH) > 3) {
            measuredNodeHeightsRef.current[nodeId] = nextH;
            changedIds.push(nodeId);
          }
        }

        if (changedIds.length === 0) return;

        onChangeBoardRef.current((prev) => {
          const changedSet = new Set(changedIds);
          // Snapshot each group's members BEFORE bounds expand so growing groups never swallow lower groups' cards
          const preMembersByGroupId: Record<string, string[]> = {};
          const claimedForSnap = new Set<string>();
          for (const grp of prev.groups) {
            const ids = getGroupMemberNodeIds(grp, prev.nodes).filter((id) => !claimedForSnap.has(id));
            ids.forEach((id) => claimedForSnap.add(id));
            preMembersByGroupId[grp.id] = ids;
          }

          let nextNodes = prev.nodes.map((n) =>
            changedSet.has(n.id) && !n.collapsed
              ? { ...n, height: measuredNodeHeightsRef.current[n.id] || n.height }
              : n
          );

          const affectedGroupIds = prev.groups
            .filter(
              (g) =>
                !g.collapsed &&
                (preMembersByGroupId[g.id] || []).some((id) => changedSet.has(id))
            )
            .map((g) => g.id);

          let nextGroups = prev.groups;
          for (const gid of affectedGroupIds) {
            const reflowed = reflowGroupAndMembers(nextGroups, nextNodes, gid, {
              explicitMemberIds: preMembersByGroupId[gid],
              measuredHeights: measuredNodeHeightsRef.current,
            });
            nextGroups = reflowed.groups;
            nextNodes = reflowed.nodes;
          }

          // Resolve vertical collisions between groups stacked in the same column
          const sortedGroups = [...nextGroups].sort((a, b) => a.y - b.y || a.x - b.x);
          const groupPosMap = new Map(sortedGroups.map((g) => [g.id, { ...g }]));
          const nodeShiftY = new Map<string, number>();
          const GROUP_STACK_GAP = 28;

          for (let i = 0; i < sortedGroups.length; i += 1) {
            const upper = groupPosMap.get(sortedGroups[i].id)!;
            const upperBottom =
              upper.y + (upper.collapsed ? 48 : upper.height) + GROUP_STACK_GAP;

            for (let j = i + 1; j < sortedGroups.length; j += 1) {
              const lower = groupPosMap.get(sortedGroups[j].id)!;
              const overlapsHorizontally =
                lower.x < upper.x + upper.width - 12 &&
                lower.x + lower.width > upper.x + 12;
              if (overlapsHorizontally && lower.y < upperBottom) {
                const deltaY = Math.round(upperBottom - lower.y);
                groupPosMap.set(lower.id, { ...lower, y: lower.y + deltaY });
                for (const mId of preMembersByGroupId[lower.id] || []) {
                  nodeShiftY.set(mId, (nodeShiftY.get(mId) || 0) + deltaY);
                }
              }
            }
          }

          if (nodeShiftY.size > 0) {
            nextGroups = nextGroups.map((g) => groupPosMap.get(g.id) || g);
            nextNodes = nextNodes.map((n) => {
              const dy = nodeShiftY.get(n.id);
              return dy ? { ...n, y: n.y + dy } : n;
            });
          }

          return {
            ...prev,
            nodes: nextNodes,
            groups: nextGroups,
          };
        });
      });
    });

    resizeObserverRef.current = ro;
    for (const el of cardDomNodesRef.current.values()) {
      ro.observe(el);
    }
    return () => {
      if (resizeBatchRafRef.current !== null) {
        window.cancelAnimationFrame(resizeBatchRafRef.current);
        resizeBatchRafRef.current = null;
      }
      ro.disconnect();
      resizeObserverRef.current = null;
    };
  }, []);

  const registerCardRef = useCallback(
    (nodeId: string) => (el: HTMLDivElement | null) => {
      const map = cardDomNodesRef.current;
      const ro = resizeObserverRef.current;
      const prevEl = map.get(nodeId);
      if (prevEl && prevEl !== el && ro) {
        ro.unobserve(prevEl);
      }
      if (el) {
        map.set(nodeId, el);
        if (ro) ro.observe(el);
      } else {
        map.delete(nodeId);
      }
    },
    []
  );

  // External Top-Bar Tidy / Fit requests
  useEffect(() => {
    if (!layoutActionRequest) return;
    if (layoutActionRequest.type === 'tidy') {
      handleTidyBoard();
    } else if (layoutActionRequest.type === 'fit') {
      handleFitViewport(latestBoardRef.current);
    }
    onConsumeLayoutAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutActionRequest?.id]);

  // Focus node request from Cmd+K Quick Switcher
  useEffect(() => {
    if (!focusNodeRequest) return;
    const target = board.nodes.find((n) => n.id === focusNodeRequest.nodeId);
    if (target) {
      handleCenterOnNode(target);
    }
    onConsumeFocusNode?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNodeRequest]);

  // Board search
  const [searchOpen, setSearchOpen] = useState(false);
  const [boardSearchQuery, setBoardSearchQuery] = useState('');
  const lastSearchToggleReqRef = useRef<number>(externalSearchToggleRequest);
  useEffect(() => {
    if (externalSearchToggleRequest !== lastSearchToggleReqRef.current) {
      lastSearchToggleReqRef.current = externalSearchToggleRequest;
      setMobileTab('canvas');
      setSearchOpen((prev) => {
        const next = !prev;
        if (next) {
          window.setTimeout(() => {
            desktopSearchInputRef.current?.focus();
            searchInputRef.current?.focus();
          }, 30);
        } else {
          setBoardSearchQuery('');
        }
        return next;
      });
    }
  }, [externalSearchToggleRequest]);

  // Link & Website modal
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkNotesInput, setLinkNotesInput] = useState('');
  const [linkIngestMode, setLinkIngestMode] = useState<UrlIngestMode>('auto');
  const [isIngestingUrl, setIsIngestingUrl] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  // Website scraper loading node ID
  const [scrapingNodeId, setScrapingNodeId] = useState<string | null>(null);
  // Image Editor batch loading node ID
  const [imageBatchLoadingId, setImageBatchLoadingId] = useState<string | null>(null);

  // Local IndexedDB compressed video object URLs for inline playback
  const [localMediaUrls, setLocalMediaUrls] = useState<Record<string, string>>({});
  const localMediaUrlsRef = useRef<Record<string, string>>({});
  localMediaUrlsRef.current = localMediaUrls;
  const activeLocalMediaUrlsRef = useRef<Set<string>>(new Set());

  const registerLocalMediaUrls = useCallback((entries: Array<[string, string]>) => {
    if (entries.length === 0) return;
    setLocalMediaUrls((prev) => {
      const next = { ...prev };
      for (const [id, url] of entries) {
        if (!url) continue;
        const previousUrl = next[id];
        if (previousUrl && previousUrl !== url && previousUrl.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(previousUrl);
          } catch {
            // ignore
          }
          activeLocalMediaUrlsRef.current.delete(previousUrl);
        }
        next[id] = url;
        if (url.startsWith('blob:')) {
          activeLocalMediaUrlsRef.current.add(url);
        }
      }
      return next;
    });
  }, []);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [compressionPreset, setCompressionPreset] = useState<'ultra-light' | 'balanced' | 'keyframes-only'>('ultra-light');
  const [videoUploadProgress, setVideoUploadProgress] = useState<{
    fileName: string;
    stage: string;
    percent: number;
  } | null>(null);

  // Guided Progressive Board Flow ("Next Step →" + "AI Suggest Next") — Movable & Orientable Dock
  const [isSuggestingNextStep, setIsSuggestingNextStep] = useState(false);
  const [aiNextStepSuggestion, setAiNextStepSuggestion] = useState<GuidedNextStepSuggestion | null>(null);
  const [suggestStepError, setSuggestStepError] = useState<string | null>(null);
  const [guidedDockLayout, setGuidedDockLayout] = useState<GuidedDockLayout>(() => {
    try {
      const raw = localStorage.getItem(LS_GUIDED_DOCK_LAYOUT);
      return raw ? sanitizeGuidedDockLayout(JSON.parse(raw)) : { ...DEFAULT_GUIDED_DOCK_LAYOUT };
    } catch {
      return { ...DEFAULT_GUIDED_DOCK_LAYOUT };
    }
  });
  const [isDraggingGuidedDock, setIsDraggingGuidedDock] = useState(false);
  const guidedDockRef = useRef<HTMLDivElement | null>(null);
  const guidedDockDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const persistGuidedDockLayout = (next: GuidedDockLayout) => {
    try {
      localStorage.setItem(LS_GUIDED_DOCK_LAYOUT, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  useEffect(() => {
    const handleResizeClamp = () => {
      const container = containerRef.current;
      const dock = guidedDockRef.current;
      if (!container || !dock) return;
      setGuidedDockLayout((prev) => {
        if (prev.x === null || prev.y === null) return prev;
        const clamped = computeClampedDockPosition({
          x: prev.x,
          y: prev.y,
          dockWidth: dock.offsetWidth,
          dockHeight: dock.offsetHeight,
          containerWidth: container.clientWidth,
          containerHeight: container.clientHeight,
        });
        if (clamped.x === prev.x && clamped.y === prev.y) return prev;
        const updated = { ...prev, ...clamped };
        persistGuidedDockLayout(updated);
        return updated;
      });
    };
    window.addEventListener('resize', handleResizeClamp);
    return () => window.removeEventListener('resize', handleResizeClamp);
  }, []);

  const handleGuidedDockPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const container = containerRef.current;
    const dock = guidedDockRef.current;
    if (!container || !dock) return;
    const containerRect = container.getBoundingClientRect();
    const dockRect = dock.getBoundingClientRect();
    const currentX = guidedDockLayout.x ?? Math.round(dockRect.left - containerRect.left);
    const currentY = guidedDockLayout.y ?? Math.round(dockRect.top - containerRect.top);
    guidedDockDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: currentX,
      originY: currentY,
    };
    setIsDraggingGuidedDock(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events
    }
  };

  const handleGuidedDockPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = guidedDockDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const container = containerRef.current;
    const dock = guidedDockRef.current;
    if (!container || !dock) return;
    const clamped = computeClampedDockPosition({
      x: drag.originX + (e.clientX - drag.startClientX),
      y: drag.originY + (e.clientY - drag.startClientY),
      dockWidth: dock.offsetWidth,
      dockHeight: dock.offsetHeight,
      containerWidth: container.clientWidth,
      containerHeight: container.clientHeight,
    });
    setGuidedDockLayout((prev) => ({ ...prev, x: clamped.x, y: clamped.y }));
  };

  const handleGuidedDockPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = guidedDockDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    guidedDockDragRef.current = null;
    setIsDraggingGuidedDock(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setGuidedDockLayout((prev) => {
      persistGuidedDockLayout(prev);
      return prev;
    });
  };

  const handleToggleGuidedDockOrientation = () => {
    const nextOrientation = guidedDockLayout.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    setGuidedDockLayout((prev) => {
      const container = containerRef.current;
      const dock = guidedDockRef.current;
      let nextX = prev.x;
      let nextY = prev.y;
      if (container && dock && nextX !== null && nextY !== null) {
        // Estimate swapped dimensions so the dock stays cleanly inside the viewport
        const estW = nextOrientation === 'vertical' ? 204 : 470;
        const estH = nextOrientation === 'vertical' ? 196 : 48;
        const clamped = computeClampedDockPosition({
          x: nextX,
          y: nextY,
          dockWidth: estW,
          dockHeight: estH,
          containerWidth: container.clientWidth,
          containerHeight: container.clientHeight,
        });
        nextX = clamped.x;
        nextY = clamped.y;
      }
      const next: GuidedDockLayout = { x: nextX, y: nextY, orientation: nextOrientation };
      persistGuidedDockLayout(next);
      return next;
    });
  };

  const handleResetGuidedDockPosition = () => {
    const next: GuidedDockLayout = {
      x: null,
      y: null,
      orientation: guidedDockLayout.orientation,
    };
    setGuidedDockLayout(next);
    persistGuidedDockLayout(next);
  };

  const nextGuidedStep = useMemo(() => getNextGuidedBoardStep(board), [board]);

  // Hydrate any localMediaId nodes & card attachments on this board from IndexedDB
  useEffect(() => {
    const existing = localMediaUrlsRef.current;
    const neededIds = new Set<string>();
    for (const n of board.nodes) {
      if (n.localMediaId && !existing[n.localMediaId]) neededIds.add(n.localMediaId);
      for (const att of n.attachments || []) {
        if (att.localMediaId && !existing[att.localMediaId]) neededIds.add(att.localMediaId);
      }
    }
    const needed = Array.from(neededIds);
    if (needed.length === 0) return;
    let cancelled = false;
    Promise.all(
      needed.map(async (id) => {
        const url = await loadCompressedMediaBlobUrl(id);
        return [id, url] as const;
      })
    ).then((pairs) => {
      if (cancelled) {
        for (const [, url] of pairs) {
          if (url && url.startsWith('blob:')) {
            try {
              URL.revokeObjectURL(url);
            } catch {
              // ignore
            }
          }
        }
        return;
      }
      const validPairs: Array<[string, string]> = [];
      for (const [id, url] of pairs) {
        if (url) validPairs.push([id, url]);
      }
      if (validPairs.length > 0) {
        registerLocalMediaUrls(validPairs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [board.nodes, registerLocalMediaUrls]);

  // Revoke all tracked blob object URLs on unmount to prevent browser memory leaks
  useEffect(() => {
    return () => {
      for (const url of activeLocalMediaUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      activeLocalMediaUrlsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    setAiNextStepSuggestion(null);
    setSuggestStepError(null);
  }, [board.id]);

  // Multimodal upload state (PDF / Audio / Image)
  const [isIngestingMedia, setIsIngestingMedia] = useState(false);

  // Mindmap loading per node
  const [mindmapLoadingId, setMindmapLoadingId] = useState<string | null>(null);

  // Voice recording & direct live dictation per node + attachment analysis
  const [recordingNodeId, setRecordingNodeId] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribingNodeId, setTranscribingNodeId] = useState<string | null>(null);
  const [dictatingNodeId, setDictatingNodeId] = useState<string | null>(null);
  const [analyzingAttachmentId, setAnalyzingAttachmentId] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const dictationSpeechRef = useRef<{ stop?: () => void } | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordedSecondsRef = useRef(0);

  // Multi-touch pinch-to-zoom tracking
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    zoom: number;
    midX: number;
    midY: number;
    origX: number;
    origY: number;
  } | null>(null);

  // Pan & Drag refs
  const panStateRef = useRef<{
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const dragNodeRef = useRef<{
    kind: 'node' | 'group';
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    memberOrigins: Array<{ id: string; x: number; y: number }>;
    initialGroupIds: string[];
  } | null>(null);

  const resizeRef = useRef<{
    kind: 'node' | 'group';
    id: string;
    startClientX: number;
    startClientY: number;
    origW: number;
    origH: number;
    initialGroupIds: string[];
  } | null>(null);

  const isDesktopCanvas =
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true;
  const viewport = ensureBoardDesktopSafeViewport(board.viewport, {
    isDesktop: isDesktopCanvas,
    isBoardFullscreen,
  });
  const chatNodes = useMemo(() => board.nodes.filter((n) => n.kind === 'chat'), [board.nodes]);
  const sourceNodes = useMemo(() => board.nodes.filter((n) => n.kind !== 'chat'), [board.nodes]);

  // Migrate untouched legacy default board viewports once per board switch
  // so top & left canvas nodes never render clipped behind top chrome or left floating dock.
  const migratedBoardViewportRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const vp = board.viewport;
    if (!vp) return;
    if (migratedBoardViewportRef.current.has(board.id)) return;
    const isDesktopNow = typeof window !== 'undefined' ? window.innerWidth >= 768 : true;
    const needsTopFix = (vp.x === 40 || vp.x === 56) && vp.y <= 36;
    const needsLeftDockFix =
      isDesktopNow && !isBoardFullscreen && (vp.x === 40 || vp.x === 56) && vp.y === 104;
    if (needsTopFix || needsLeftDockFix) {
      migratedBoardViewportRef.current.add(board.id);
      onChangeBoardRef.current((prev) => ({
        ...prev,
        viewport: ensureBoardDesktopSafeViewport(prev.viewport, {
          isDesktop: isDesktopNow,
          isBoardFullscreen,
        }),
      }));
    } else {
      migratedBoardViewportRef.current.add(board.id);
    }
  }, [board.id, board.viewport, isBoardFullscreen]);

  useEffect(() => {
    if (pendingPrompt) setMobileTab('chat');
  }, [pendingPrompt]);

  const commitBoardMutation = (
    updater: (prev: AiBoard) => AiBoard,
    options?: { immediate?: boolean }
  ) => {
    setUndoStack((prevStack) => [...prevStack.slice(-24), latestBoardRef.current]);
    setRedoStack([]);
    onChangeBoard(updater, options);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r.slice(-24), board]);
    onChangeBoard(() => previous);
    onNotify?.('Undid last board change');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s.slice(-24), board]);
    onChangeBoard(() => next);
    onNotify?.('Redid board change');
  };

  // Direct URL Paste Magic on Canvas
  useEffect(() => {
    const handlePaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      const raw = e.clipboardData?.getData('text/plain')?.trim() || '';
      if (!/^https?:\/\/\S+$/i.test(raw)) return;
      e.preventDefault();
      const platform = extractPlatformFromUrl(raw);
      if (platform === 'web' || platform === 'other') {
        await spawnScrapedWebsiteNode(raw);
      } else {
        await spawnIngestedUrlNode(raw, 'auto');
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditing =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;

      if (isMod && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 30);
        return;
      }

      if (isMod && e.key.toLowerCase() === 'z' && !isEditing) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if (isEditing) return;

      const lower = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
      } else if (lower === 'v') {
        setMode('select');
      } else if (lower === 'h') {
        setMode('pan');
      } else if (e.key === '0' || e.key === '1') {
        handleFitViewport();
      } else if (e.key === '=' || e.key === '+') {
        handleZoomBy(0.12);
      } else if (e.key === '-') {
        handleZoomBy(-0.12);
      } else if (lower === 'z' && !isMod) {
        const primaryChat = chatNodes[0];
        if (primaryChat) handleCenterOnNode(primaryChat);
      } else if (lower === 'f' && !isMod) {
        const targetId = fullscreenNodeId
          ? null
          : selectedNodeId || chatNodes[0]?.id || null;
        setFullscreenNodeId(targetId);
      } else if (lower === 'c' && !isMod) {
        handleAddChatNode();
      } else if (lower === 'i' && !isMod) {
        handleAddImageEditorNode();
      } else if (lower === 's' && !isMod) {
        setLinkIngestMode('auto');
        setLinkModalOpen(true);
      } else if (lower === 'u' && !isMod) {
        fileInputRef.current?.click();
      } else if (lower === 'r' && !isMod) {
        handleAddVoiceCard();
      } else if (lower === 't' && !isMod) {
        handleAddNote();
      } else if (lower === 'a' && !isMod) {
        handleAddAnnotationNode();
      } else if (lower === 'w' && !isMod) {
        setLinkIngestMode('landing-page');
        setLinkModalOpen(true);
      } else if (lower === 'm' && !isMod) {
        handleAddStarterMindmapNode();
      } else if (lower === 'g' && !isMod) {
        handleAddGroup();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId) {
        handleDeleteNode(selectedNodeId);
        setSelectedNodeId(null);
      } else if (e.key === 'Escape') {
        setWireDraft(null);
        setMarqueeDraft(null);
        setLinkModalOpen(false);
        setSearchOpen(false);
        setContextMenu(null);
        setFullscreenNodeId(null);
        setEditingAnnotationId(null);
        setSelectedNodeId(null);
        setSelectedNodeIds([]);
        setFocusedNodeId(null);
        setSelectedGroupId(null);
        setFocusedGroupId(null);
        setHoveredSourceKey(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNodeId, fullscreenNodeId, board, undoStack, redoStack]);

  // Cleanup voice timer
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 100, y: 100 };
    return {
      x: (clientX - rect.left - viewport.x) / viewport.zoom,
      y: (clientY - rect.top - viewport.y) / viewport.zoom,
    };
  };

  const collectBoardObstacleRects = (targetBoard: AiBoard) => [
    ...targetBoard.groups.map((g) => ({
      x: g.x,
      y: g.y,
      width: g.width,
      height: g.collapsed ? 48 : g.height,
    })),
    ...targetBoard.nodes.map((n) => ({
      x: n.x,
      y: n.y,
      width: n.width || BOARD_STANDARD_CARD_WIDTH,
      height: getBoardNodeVisualHeight(n, measuredNodeHeightsRef.current),
    })),
  ];

  const getLeftZoneSpawnPos = (cardWidth = BOARD_STANDARD_CARD_WIDTH, cardHeight = 200) => {
    const cur = latestBoardRef.current;
    const primaryChat = cur.nodes.find((n) => n.kind === 'chat');
    const rects = collectBoardObstacleRects(cur);
    return findCollisionFreePosition(
      rects,
      { width: cardWidth, height: cardHeight },
      {
        gap: 28,
        preferredOrigin: { x: 48, y: 48 },
        ...(primaryChat ? { maxRightX: primaryChat.x - BOARD_ZONE_GAP_X } : {}),
      }
    );
  };

  const getRightZoneSpawnPos = (cardWidth = 360, cardHeight = 280) => {
    const cur = latestBoardRef.current;
    const primaryChat = cur.nodes.find((n) => n.kind === 'chat');
    const rects = collectBoardObstacleRects(cur);
    const minX = primaryChat ? primaryChat.x + primaryChat.width + BOARD_ZONE_GAP_X : 680;
    return findCollisionFreePosition(
      rects,
      { width: cardWidth, height: cardHeight },
      {
        gap: 28,
        preferredOrigin: { x: minX, y: primaryChat ? primaryChat.y : 48 },
        minX,
      }
    );
  };

  const getCenterSpawnPos = (_offset = 0) => getLeftZoneSpawnPos();

  const handleFitViewport = useCallback(
    (targetBoard: AiBoard = latestBoardRef.current) => {
      const el = containerRef.current;
      const rect = el?.getBoundingClientRect();
      const width =
        el?.clientWidth || rect?.width || (typeof window !== 'undefined' ? window.innerWidth : 1100);
      const height =
        el?.clientHeight ||
        rect?.height ||
        (typeof window !== 'undefined' ? window.innerHeight : 700);
      const next = computeBoardFitViewport(targetBoard, width, height);
      onChangeBoard((prev) => ({ ...prev, viewport: next }));
    },
    [onChangeBoard]
  );

  // Auto-fit board viewport on mount, board switch, and desktop/tablet/mobile breakpoint transitions
  const lastFitSignatureRef = useRef<string>('');
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const resolveBucket = (w: number) => (w < 768 ? 'mobile' : w <= 1120 ? 'compact' : 'desktop');
    const syncFitIfNeeded = (force = false) => {
      const el = containerRef.current;
      const w = el?.clientWidth || window.innerWidth;
      const h = el?.clientHeight || window.innerHeight;
      if (w <= 0 || h <= 0) return;
      const bucket = resolveBucket(w);
      const sig = `${board.id}::${bucket}`;
      if (!force && lastFitSignatureRef.current === sig) return;
      lastFitSignatureRef.current = sig;
      if (bucket === 'mobile' || bucket === 'compact') {
        handleFitViewport(latestBoardRef.current);
      }
    };
    const raf = window.requestAnimationFrame(() => syncFitIfNeeded(false));
    const onResize = () => syncFitIfNeeded(false);
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [board.id, handleFitViewport]);

  const handleTidyBoard = () => {
    const arranged = autoArrangeAiBoard(latestBoardRef.current, new Date().toISOString(), {
      measuredHeights: measuredNodeHeightsRef.current,
    });
    const el = containerRef.current;
    const rect = el?.getBoundingClientRect();
    const nextViewport = computeBoardFitViewport(
      arranged,
      el?.clientWidth || rect?.width || 1100,
      el?.clientHeight || rect?.height || 700
    );
    commitBoardMutation(() => ({ ...arranged, viewport: nextViewport }));
    onNotify?.('Tidied board into Left-to-Right layout');
  };

  const handleExportMarkdown = () => {
    const md = exportBoardToMarkdown(board);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(board.title || 'mr-agent-board').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify?.('Exported board to Markdown (.md)');
  };

  const handleCenterOnNode = (node: AiBoardNode) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const w = rect?.width || 1100;
    const h = rect?.height || 700;
    const targetZoom = Math.max(0.75, Math.min(1.1, viewport.zoom));
    const centerX = node.x + node.width / 2;
    const centerY = node.y + node.height / 2;
    setSelectedNodeId(node.id);
    setSelectedNodeIds([node.id]);
    onChangeBoard((prev) => ({
      ...prev,
      viewport: {
        x: Math.round(w / 2 - centerX * targetZoom),
        y: Math.round(h / 2 - centerY * targetZoom),
        zoom: targetZoom,
      },
    }));
  };

  const handleZoomBy = (delta: number) => {
    onChangeBoard((prev) => {
      const curZoom = prev.viewport?.zoom ?? 0.9;
      const nextZoom = Math.max(0.35, Math.min(2, Number((curZoom + delta).toFixed(2))));
      return { ...prev, viewport: { ...prev.viewport, zoom: nextZoom } };
    });
  };

  const handleNativeWheelRef = useRef<(e: WheelEvent) => void>(() => {});
  handleNativeWheelRef.current = (e: WheelEvent) => {
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        '[data-onboarding-scroll="true"], [data-testid="onboarding-experience"], [data-testid="aiboard-folders-corner-dock"], [data-testid="aiboard-folders-wheel-tray"], .ab-toolbar, [data-wheel-isolated="true"], [data-testid="desktop-board-card-search"], [data-testid="aiboard-desktop-floating-bar"], [data-testid="ai-chat-tool-strip"]'
      ) ||
      (typeof document !== 'undefined' &&
        Boolean(document.querySelector('[data-testid="onboarding-experience"]')))
    ) {
      return;
    }
    e.preventDefault();
    if (groupEmojiOpenId) setGroupEmojiOpenId(null);
    if (contextMenu) setContextMenu(null);
    dismissAllPopovers();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    onChangeBoard((prev) => {
      const cur = ensureBoardTopClearanceViewport(prev.viewport || DEFAULT_BOARD_VIEWPORT);
      const nextZoom = Math.max(0.35, Math.min(2, Number((cur.zoom * factor).toFixed(3))));
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const worldX = (mouseX - cur.x) / cur.zoom;
      const worldY = (mouseY - cur.y) / cur.zoom;
      return {
        ...prev,
        viewport: {
          x: Math.round(mouseX - worldX * nextZoom),
          y: Math.round(mouseY - worldY * nextZoom),
          zoom: nextZoom,
        },
      };
    });
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      handleNativeWheelRef.current(e);
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onNativeWheel);
    };
  }, []);

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    setContextMenu(null);
    setGroupEmojiOpenId(null);
    dismissAllPopovers();
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    if (activePointersRef.current.size === 2) {
      panStateRef.current = null;
      setMarqueeDraft(null);
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = containerRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left || 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top || 0);
      pinchStartRef.current = {
        dist: Math.max(10, dist),
        zoom: viewport.zoom,
        midX,
        midY,
        origX: viewport.x,
        origY: viewport.y,
      };
      return;
    }

    setSelectedNodeId(null);
    setSelectedNodeIds([]);
    setFocusedNodeId(null);
    setSelectedGroupId(null);
    setFocusedGroupId(null);
    setHoveredSourceKey(null);
    setWireDraft(null);

    const shouldMarquee = mode === 'select' && !spacePressed && e.button === 0 && e.pointerType === 'mouse';
    if (shouldMarquee) {
      const pt = screenToWorld(e.clientX, e.clientY);
      setMarqueeDraft({ startX: pt.x, startY: pt.y, currentX: pt.x, currentY: pt.y });
    } else {
      panStateRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: viewport.x,
        origY: viewport.y,
      };
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const p0 = pinchStartRef.current;
      const scale = dist / p0.dist;
      const nextZoom = Math.max(0.35, Math.min(2, Number((p0.zoom * scale).toFixed(3))));
      const worldX = (p0.midX - p0.origX) / p0.zoom;
      const worldY = (p0.midY - p0.origY) / p0.zoom;
      onChangeBoard((prev) => ({
        ...prev,
        viewport: {
          x: Math.round(p0.midX - worldX * nextZoom),
          y: Math.round(p0.midY - worldY * nextZoom),
          zoom: nextZoom,
        },
      }));
      return;
    }

    if (wireDraft) {
      const pt = screenToWorld(e.clientX, e.clientY);
      setWireDraft((prev) => (prev ? { ...prev, currentX: pt.x, currentY: pt.y } : null));
      return;
    }

    if (marqueeDraft) {
      const pt = screenToWorld(e.clientX, e.clientY);
      const nextDraft = { ...marqueeDraft, currentX: pt.x, currentY: pt.y };
      setMarqueeDraft(nextDraft);
      const ids = computeMarqueeSelectedNodeIds(board.nodes, {
        x: Math.min(nextDraft.startX, nextDraft.currentX),
        y: Math.min(nextDraft.startY, nextDraft.currentY),
        width: Math.abs(nextDraft.currentX - nextDraft.startX),
        height: Math.abs(nextDraft.currentY - nextDraft.startY),
      });
      setSelectedNodeIds(ids);
      return;
    }

    if (resizeRef.current) {
      const r = resizeRef.current;
      const dx = (e.clientX - r.startClientX) / viewport.zoom;
      const dy = (e.clientY - r.startClientY) / viewport.zoom;
      if (r.kind === 'node') {
        onChangeBoard((prev) => {
          const resizedNodes = prev.nodes.map((n) =>
            n.id === r.id
              ? {
                  ...n,
                  width: Math.max(180, Math.min(920, Math.round(r.origW + dx))),
                  height: Math.max(70, Math.min(950, Math.round(r.origH + dy))),
                }
              : n
          );
          const resolvedNodes = resolveCardOverlapAndReflow(resizedNodes, r.id, {
            mode: 'reflow',
          });
          const nextGroups = recalculateGroupBounds(prev.groups, resolvedNodes, {
            targetGroupIds: r.initialGroupIds,
            measuredHeights: measuredNodeHeightsRef.current,
          });
          return { ...prev, nodes: resolvedNodes, groups: nextGroups };
        });
      } else {
        onChangeBoard((prev) => ({
          ...prev,
          groups: prev.groups.map((g) =>
            g.id === r.id
              ? {
                  ...g,
                  width: Math.max(280, Math.min(1400, Math.round(r.origW + dx))),
                  height: Math.max(160, Math.min(1400, Math.round(r.origH + dy))),
                }
              : g
          ),
        }));
      }
      return;
    }

    if (dragNodeRef.current) {
      const d = dragNodeRef.current;
      const dx = (e.clientX - d.startClientX) / viewport.zoom;
      const dy = (e.clientY - d.startClientY) / viewport.zoom;
      if (d.kind === 'node') {
        const nextX = Math.round(d.origX + dx);
        const nextY = Math.round(d.origY + dy);
        const curBoard = latestBoardRef.current;
        const dragged = curBoard.nodes.find((n) => n.id === d.id);
        if (dragged && dragged.kind !== 'chat' && dragged.kind !== 'annotation') {
          const cx = nextX + (dragged.width || BOARD_STANDARD_CARD_WIDTH) / 2;
          const cy =
            nextY + getBoardNodeVisualHeight(dragged, measuredNodeHeightsRef.current) / 2;
          const dropGrp = findDropTargetGroup({ x: cx, y: cy }, curBoard.groups);
          setHoveredDropGroupId(dropGrp ? dropGrp.id : null);
        } else {
          setHoveredDropGroupId(null);
        }

        onChangeBoard((prev) => {
          const movedNodes = prev.nodes.map((n) =>
            n.id === d.id ? { ...n, x: nextX, y: nextY } : n
          );
          let nextGroups = prev.groups;
          if (d.initialGroupIds.length > 0) {
            const membershipMap: Record<string, string[]> = {};
            for (const gid of d.initialGroupIds) {
              const g = prev.groups.find((x) => x.id === gid);
              if (g) {
                membershipMap[gid] = getGroupMemberNodeIds(g, movedNodes);
              }
            }
            nextGroups = recalculateGroupBounds(prev.groups, movedNodes, {
              targetGroupIds: d.initialGroupIds,
              membershipMap,
              measuredHeights: measuredNodeHeightsRef.current,
            });
          }
          return { ...prev, nodes: movedNodes, groups: nextGroups };
        });
      } else {
        const originMap = new Map(d.memberOrigins.map((m) => [m.id, m]));
        onChangeBoard((prev) => ({
          ...prev,
          groups: prev.groups.map((g) =>
            g.id === d.id ? { ...g, x: Math.round(d.origX + dx), y: Math.round(d.origY + dy) } : g
          ),
          nodes: prev.nodes.map((n) => {
            const orig = originMap.get(n.id);
            return orig ? { ...n, x: Math.round(orig.x + dx), y: Math.round(orig.y + dy) } : n;
          }),
        }));
      }
      return;
    }

    if (panStateRef.current) {
      const p = panStateRef.current;
      const dx = e.clientX - p.startClientX;
      const dy = e.clientY - p.startClientY;
      onChangeBoard((prev) => ({
        ...prev,
        viewport: {
          ...prev.viewport,
          x: Math.round(p.origX + dx),
          y: Math.round(p.origY + dy),
        },
      }));
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) pinchStartRef.current = null;
    if (marqueeDraft) setMarqueeDraft(null);
    const activeDrag = dragNodeRef.current;
    panStateRef.current = null;
    dragNodeRef.current = null;
    resizeRef.current = null;
    setHoveredDropGroupId(null);

    if (activeDrag && activeDrag.kind === 'node') {
      const curBoard = latestBoardRef.current;
      const moved = curBoard.nodes.find((n) => n.id === activeDrag.id);
      if (moved && moved.kind !== 'chat' && moved.kind !== 'annotation') {
        const cx = moved.x + (moved.width || BOARD_STANDARD_CARD_WIDTH) / 2;
        const cy =
          moved.y + getBoardNodeVisualHeight(moved, measuredNodeHeightsRef.current) / 2;
        const dropTarget = findDropTargetGroup({ x: cx, y: cy }, curBoard.groups);
        if (dropTarget) {
          onChangeBoard((prev) =>
            snapCardIntoGroup(prev, activeDrag.id, dropTarget.id, {
              previousGroupIds: activeDrag.initialGroupIds,
              measuredHeights: measuredNodeHeightsRef.current,
            })
          );
        } else {
          onChangeBoard((prev) => {
            const nonOverlapping = resolveCardOverlapAndReflow(prev.nodes, activeDrag.id, {
              mode: 'block-drag',
            });
            let nextGroups = prev.groups;
            if (activeDrag.initialGroupIds.length > 0) {
              const map: Record<string, string[]> = {};
              for (const gid of activeDrag.initialGroupIds) {
                const grp = prev.groups.find((x) => x.id === gid);
                if (grp) {
                  map[gid] = getGroupMemberNodeIds(grp, nonOverlapping).filter(
                    (id) => id !== activeDrag.id
                  );
                }
              }
              nextGroups = recalculateGroupBounds(prev.groups, nonOverlapping, {
                targetGroupIds: activeDrag.initialGroupIds,
                membershipMap: map,
                measuredHeights: measuredNodeHeightsRef.current,
              });
            }
            return { ...prev, nodes: nonOverlapping, groups: nextGroups };
          });
        }
      }
    }
  };

  const nextZIndex = () => Math.max(1, ...board.nodes.map((n) => n.zIndex || 1)) + 1;

  const emitNodeContext = (node: AiBoardNode) => {
    onSelectCopilotContext?.({
      kind: 'board-card',
      id: node.id,
      title: node.title || 'Board Card',
      subtitle: `${node.platform ? node.platform.toUpperCase() : node.kind.toUpperCase()} · ${board.title}`,
      snippet: (node.content || node.sourceUrl || '').slice(0, 500),
      platform: node.platform,
      sourceUrl: node.sourceUrl,
    });
  };

  const emitGroupContext = (group: AiBoardGroup) => {
    const memberIds = getGroupMemberNodeIds(group, board.nodes);
    const members = board.nodes.filter((n) => memberIds.includes(n.id));
    onSelectCopilotContext?.({
      kind: 'board-group',
      id: group.id,
      title: `${group.title} Group`,
      subtitle: tUi('board:canvas.cardsOnBoard', { count: members.length, board: board.title }),
      snippet: members.map((m) => `${m.title}: ${(m.content || '').slice(0, 140)}`).join('\n').slice(0, 600),
    });
  };

  const startNodeDragFromClientPoint = (node: AiBoardNode, clientX: number, clientY: number) => {
    if (mode === 'pan' || spacePressed) return;
    setSelectedNodeId(node.id);
    if (!selectedNodeIds.includes(node.id)) setSelectedNodeIds([node.id]);
    emitNodeContext(node);
    const topZ = nextZIndex();
    const initialGroupIds = board.groups
      .filter((g) => getGroupMemberNodeIds(g, board.nodes).includes(node.id))
      .map((g) => g.id);
    onChangeBoard((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === node.id ? { ...n, zIndex: topZ } : n)),
    }));
    dragNodeRef.current = {
      kind: 'node',
      id: node.id,
      startClientX: clientX,
      startClientY: clientY,
      origX: node.x,
      origY: node.y,
      memberOrigins: [],
      initialGroupIds,
    };
  };

  const handleStartDragNode = (node: AiBoardNode, e: React.PointerEvent) => {
    if (mode === 'pan' || spacePressed) return;
    e.stopPropagation();
    startNodeDragFromClientPoint(node, e.clientX, e.clientY);
  };

  const handleStartDragGroup = (group: AiBoardGroup, e: React.PointerEvent) => {
    if (mode === 'pan' || spacePressed) return;
    e.stopPropagation();
    emitGroupContext(group);
    const memberIds = getGroupMemberNodeIds(group, board.nodes);
    const memberOrigins = board.nodes
      .filter((n) => memberIds.includes(n.id))
      .map((n) => ({ id: n.id, x: n.x, y: n.y }));
    dragNodeRef.current = {
      kind: 'group',
      id: group.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: group.x,
      origY: group.y,
      memberOrigins,
      initialGroupIds: [],
    };
  };

  const handleStartResize = (
    kind: 'node' | 'group',
    id: string,
    origW: number,
    origH: number,
    e: React.PointerEvent
  ) => {
    e.stopPropagation();
    if (kind === 'node') {
      manuallyResizedNodeIdsRef.current.add(id);
    }
    const initialGroupIds =
      kind === 'node'
        ? board.groups.filter((g) => getGroupMemberNodeIds(g, board.nodes).includes(id)).map((g) => g.id)
        : [];
    resizeRef.current = {
      kind,
      id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origW,
      origH,
      initialGroupIds,
    };
  };

  const handleUpdateNode = (nodeId: string, patch: Partial<AiBoardNode>) => {
    onChangeBoard((prev) => {
      const affectedGroupIds = prev.groups
        .filter((g) => getGroupMemberNodeIds(g, prev.nodes).includes(nodeId))
        .map((g) => g.id);
      const patchedNodes = prev.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n));
      const geometryChanged =
        patch.width !== undefined ||
        patch.height !== undefined ||
        patch.collapsed !== undefined ||
        patch.attachments !== undefined;
      const finalNodes = geometryChanged
        ? resolveCardOverlapAndReflow(patchedNodes, nodeId, {
            mode: 'reflow',
          })
        : patchedNodes;
      const finalGroups =
        geometryChanged && affectedGroupIds.length > 0
          ? recalculateGroupBounds(prev.groups, finalNodes, {
              targetGroupIds: affectedGroupIds,
              measuredHeights: measuredNodeHeightsRef.current,
            })
          : prev.groups;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        nodes: finalNodes,
        groups: finalGroups,
      };
    });
  };

  const handleFitGroupBox = (groupId: string) => {
    onChangeBoard((prev) => {
      const reflowed = reflowGroupAndMembers(prev.groups, prev.nodes, groupId, {
        measuredHeights: measuredNodeHeightsRef.current,
      });
      return {
        ...prev,
        groups: reflowed.groups,
        nodes: reflowed.nodes,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleDeleteNode = (nodeId: string) => {
    commitBoardMutation((prev) => {
      const affectedGroupIds = prev.groups
        .filter((g) => getGroupMemberNodeIds(g, prev.nodes).includes(nodeId))
        .map((g) => g.id);
      const nextNodes = prev.nodes.filter((n) => n.id !== nodeId);
      const nextGroups =
        affectedGroupIds.length > 0
          ? recalculateGroupBounds(prev.groups, nextNodes, { targetGroupIds: affectedGroupIds })
          : prev.groups;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        nodes: nextNodes,
        edges: prev.edges.filter((e) => e.sourceId !== nodeId && e.targetId !== nodeId),
        groups: nextGroups,
      };
    });
    setSelectedNodeIds((ids) => ids.filter((x) => x !== nodeId));
  };

  const handleDuplicateNode = (nodeId: string) => {
    const result = duplicateBoardNode(board, nodeId);
    if (!result) return;
    const dupNode = result.nextBoard.nodes.find((n) => n.id === result.duplicatedNodeId);
    commitBoardMutation(() => result.nextBoard);
    setSelectedNodeId(result.duplicatedNodeId);
    onNotify?.(`Duplicated "${dupNode?.title || 'card'}"`);
  };

  const handleForkChat = (chatNodeId: string) => {
    const result = forkChatNode(board, chatNodeId);
    if (!result) return;
    commitBoardMutation(() => result.nextBoard);
    setSelectedNodeId(result.forkedNodeId);
    onNotify?.('Forked AI Chat with wired sources');
  };

  const handleDeleteGroup = (groupId: string) => {
    commitBoardMutation((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      groups: prev.groups.filter((g) => g.id !== groupId),
      edges: prev.edges.filter((e) => e.sourceId !== groupId && e.targetId !== groupId),
    }));
  };

  const handleUngroup = (groupId: string) => {
    commitBoardMutation((prev) => ungroupNodes(prev, groupId));
    onNotify?.('Ungrouped cards onto open canvas');
  };

  const handleGroupSelectedNodes = () => {
    const picked = board.nodes.filter((n) => selectedNodeIds.includes(n.id) && n.kind !== 'chat');
    if (picked.length === 0) return;
    const minX = Math.min(...picked.map((n) => n.x)) - 24;
    const minY = Math.min(...picked.map((n) => n.y)) - 68;
    const maxX = Math.max(...picked.map((n) => n.x + n.width)) + 24;
    const maxY = Math.max(...picked.map((n) => n.y + n.height)) + 24;
    const nowIso = new Date().toISOString();
    const grp: AiBoardGroup = {
      id: `grp-${Date.now()}`,
      icon: '🧠',
      title: `Selected Group (${picked.length})`,
      subtitle: 'Created from marquee selection',
      x: Math.round(minX),
      y: Math.round(minY),
      width: Math.max(320, Math.round(maxX - minX)),
      height: Math.max(220, Math.round(maxY - minY)),
      accentColor: '#2BB3C0',
      createdAt: nowIso,
    };
    commitBoardMutation((prev) => ({
      ...prev,
      groups: [...prev.groups, grp],
      updatedAt: nowIso,
    }));
    setSelectedNodeIds([]);
    onNotify?.(`Grouped ${picked.length} cards`);
  };

  const handleDeleteSelectedNodes = () => {
    if (selectedNodeIds.length === 0) return;
    const idSet = new Set(selectedNodeIds);
    commitBoardMutation((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => !idSet.has(n.id)),
      edges: prev.edges.filter((e) => !idSet.has(e.sourceId) && !idSet.has(e.targetId)),
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeIds([]);
    onNotify?.(`Deleted ${idSet.size} selected cards`);
  };

  const handleDuplicateSelectedNodes = () => {
    let curBoard = board;
    const newIds: string[] = [];
    for (const id of selectedNodeIds) {
      const res = duplicateBoardNode(curBoard, id);
      if (res) {
        curBoard = res.nextBoard;
        newIds.push(res.duplicatedNodeId);
      }
    }
    if (newIds.length > 0) {
      commitBoardMutation(() => curBoard);
      setSelectedNodeIds(newIds);
      onNotify?.(`Duplicated ${newIds.length} cards`);
    }
  };

  const handleUpdateGroupTitle = (groupId: string, title: string) => {
    onChangeBoard((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => (g.id === groupId ? { ...g, title } : g)),
    }));
  };

  const handleToggleDirectWire = (
    sourceId: string,
    sourceType: 'node' | 'group',
    sourceLabel: string
  ) => {
    const primaryChat = chatNodes[0];
    if (!primaryChat) return;
    commitBoardMutation((prev) => {
      const exists = prev.edges.find(
        (e) => e.sourceId === sourceId && e.sourceType === sourceType && e.targetId === primaryChat.id
      );
      if (exists) {
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          edges: prev.edges.filter((e) => e.id !== exists.id),
        };
      }
      const nextEdge: AiBoardEdge = {
        id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sourceId,
        sourceType,
        targetId: primaryChat.id,
        label: sourceLabel.slice(0, 28),
      };
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        edges: [...prev.edges, nextEdge],
      };
    });
  };

  const handleStartWireFrom = (
    sourceId: string,
    sourceType: 'node' | 'group',
    sourceLabel: string,
    anchorX: number,
    anchorY: number,
    e: React.PointerEvent
  ) => {
    e.stopPropagation();
    setWireDraft({
      sourceId,
      sourceType,
      sourceLabel,
      startX: anchorX,
      startY: anchorY,
      currentX: anchorX + 60,
      currentY: anchorY,
    });
  };

  const handleCompleteWireToChat = (chatNodeId: string) => {
    if (!wireDraft) return;
    const draft = wireDraft;
    setWireDraft(null);
    commitBoardMutation((prev) => {
      const dup = prev.edges.some(
        (e) => e.sourceId === draft.sourceId && e.sourceType === draft.sourceType && e.targetId === chatNodeId
      );
      if (dup) return prev;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        edges: [
          ...prev.edges,
          {
            id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sourceId: draft.sourceId,
            sourceType: draft.sourceType,
            targetId: chatNodeId,
            label: draft.sourceLabel.slice(0, 28),
          },
        ],
      };
    });
  };

  const handleToggleEdgePaused = (edgeId: string) => {
    commitBoardMutation((prev) => toggleEdgePausedState(prev, edgeId));
  };

  const handleWireAllToChat = (chatNodeId: string) => {
    commitBoardMutation((prev) => wireAllBoardSourcesToChat(prev, chatNodeId));
    onNotify?.('Wired all board groups & cards into AI Chat');
  };

  const handleDeleteEdge = (edgeId: string) => {
    commitBoardMutation((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      edges: prev.edges.filter((e) => e.id !== edgeId),
    }));
  };

  // --- Creation Helpers ---
  const addNode = (
    partial: Omit<AiBoardNode, 'id' | 'x' | 'y' | 'zIndex' | 'createdAt' | 'updatedAt'>,
    pos?: { x: number; y: number }
  ) => {
    const nowIso = new Date().toISOString();
    const isOutput = partial.kind === 'content-project' || partial.kind === 'output';
    const spawn =
      pos ||
      (isOutput
        ? getRightZoneSpawnPos(partial.width || 360, partial.height || 270)
        : getLeftZoneSpawnPos(partial.width || BOARD_STANDARD_CARD_WIDTH, partial.height || 200));
    const id = `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newNode: AiBoardNode = {
      ...partial,
      id,
      x: spawn.x,
      y: spawn.y,
      zIndex: nextZIndex(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    commitBoardMutation((prev) => ({
      ...prev,
      updatedAt: nowIso,
      nodes: [...prev.nodes, newNode],
    }));
    setSelectedNodeId(id);
    setSelectedNodeIds([id]);
    return newNode;
  };

  const handleAddNote = (pos?: { x: number; y: number }) => {
    const created = addNode(
      {
        kind: 'note',
        title: 'Creator Note',
        width: BOARD_STANDARD_CARD_WIDTH,
        height: 175,
        accentColor: '#38bdf8',
        content: 'Drop your raw hook angle, story beat, or reference notes here...',
      },
      pos
    );
    return created;
  };

  const handleAddNoteToGroup = (groupId: string) => {
    const nowIso = new Date().toISOString();
    let createdId = '';
    commitBoardMutation((prev) => {
      const res = addNoteToGroup(prev, groupId, {
        measuredHeights: measuredNodeHeightsRef.current,
        nowIso,
      });
      if (!res) return prev;
      createdId = res.createdNode.id;
      return res.board;
    });
    if (!createdId) return;
    setSelectedNodeId(createdId);
    setSelectedNodeIds([createdId]);
    setEditingNoteNodeIds((prev) => ({ ...prev, [createdId]: true }));
    window.requestAnimationFrame(() => {
      const ta = document.querySelector<HTMLTextAreaElement>(
        `[data-node-id="${createdId}"] textarea`
      );
      ta?.focus();
    });
    onNotify?.('Added note inside group');
  };

  const handleAddAnnotationNode = (pos?: { x: number; y: number }) => {
    const created = addNode(
      {
        kind: 'annotation',
        title: 'Canvas Header',
        width: 340,
        height: 84,
        accentColor: '#38bdf8',
        content: 'Step Headline / Section Label',
        annotationStyle: {
          fontSize: 28,
          bold: true,
          italic: false,
          align: 'left',
          textColor: '#F8FAFC',
        },
      },
      pos
    );
    setEditingAnnotationId(created.id);
  };

  const handleAddImageEditorNode = () => {
    const defaultCfg: ImageEditorConfig = {
      aspectRatio: '16:9',
      batchCount: 2,
      quality: 'high',
      prompt: `Clean high-contrast thumbnail visual for ${activeBrand.name}: bold 3-word text callout, dramatic rim lighting`,
      variants: [],
    };
    addNode({
      kind: 'image-editor',
      title: 'Image Batch Studio',
      width: 360,
      height: 340,
      accentColor: '#38bdf8',
      content: defaultCfg.prompt,
      imageEditorConfig: defaultCfg,
    });
  };

  const handleAddContentProjectNode = () => {
    addNode(
      {
        kind: 'content-project',
        title: `${activeBrand.name} Content Post`,
        width: 360,
        height: 290,
        accentColor: '#38bdf8',
        content: 'Write or wire AI Chat output here, then send directly to Repurpose.',
        contentProjectData: {
          title: `${activeBrand.name} Content Post`,
          postText: '',
          status: 'draft',
          targetChannels: ['instagram', 'tiktok'],
        },
      },
      getRightZoneSpawnPos(360, 290)
    );
  };

  const handleAddStarterMindmapNode = () => {
    addNode({
      kind: 'mindmap',
      title: 'Topic Branch Node',
      width: BOARD_STANDARD_CARD_WIDTH,
      height: 168,
      accentColor: '#38bdf8',
      mindmapLevel: 0,
      content: 'Core Hook Angle — double-click to edit or click Mindmap to auto-expand sub-branches.',
    });
  };

  const handleAddVoiceCard = () => {
    addNode({
      kind: 'voice',
      title: 'Voice Brainstorm Note',
      width: BOARD_STANDARD_CARD_WIDTH,
      height: 196,
      accentColor: '#38bdf8',
      durationSeconds: 0,
      content: '',
    });
  };

  const handleAddGroup = () => {
    const nowIso = new Date().toISOString();
    const grpWidth = BOARD_STANDARD_CARD_WIDTH + BOARD_GROUP_PAD_X * 2;
    const spawn = getLeftZoneSpawnPos(grpWidth, 260);
    const grpId = `grp-${Date.now()}`;
    const newGroup: AiBoardGroup = {
      id: grpId,
      icon: GROUP_EMOJIS[board.groups.length % GROUP_EMOJIS.length],
      title: `Group ${board.groups.length + 1}`,
      subtitle: 'Drag cards inside & wire this group to AI Chat',
      x: spawn.x,
      y: spawn.y,
      width: grpWidth,
      height: 260,
      accentColor: '#38bdf8',
      createdAt: nowIso,
    };
    commitBoardMutation((prev) => ({
      ...prev,
      updatedAt: nowIso,
      groups: [...prev.groups, newGroup],
    }));
  };

  const handleAddChatNode = () => {
    const nowIso = new Date().toISOString();
    const spawn = getCenterSpawnPos(160);
    addNode(
      {
        kind: 'chat',
        title: `${activeBrand.name} AI Chat`,
        width: 500,
        height: 620,
        accentColor: '#6366F1',
        content: '',
        chatFocusPreset: 'poppy-balanced',
        chatBrandId: activeBrand.id,
        chatMessages: [
          {
            id: `msg-init-${Date.now()}`,
            role: 'assistant',
            text: `New ${activeBrand.name} Strategy Chat ready. Wire any card or Group into the left port or type \`/\` for prompts.`,
            toolMode: 'chat',
            createdAt: nowIso,
          },
        ],
      },
      spawn
    );
  };

  const spawnScrapedWebsiteNode = async (url: string, targetNodeId?: string) => {
    if (targetNodeId) setScrapingNodeId(targetNodeId);
    else setIsIngestingUrl(true);
    try {
      const resp = await aiFetch('/api/agent/scrape-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, brandName: activeBrand.name }),
      });
      const data = (await resp.json()) as {
        domain?: string;
        title?: string;
        summary?: string;
        highlights?: string[];
        scrapedAtLabel?: string;
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Unable to scrape website');

      if (targetNodeId) {
        handleUpdateNode(targetNodeId, {
          title: data.title || 'Scraped Website',
          content: data.summary || '',
          highlights: data.highlights || [],
          scrapedDomain: data.domain,
          scrapedAtLabel: data.scrapedAtLabel || tUi('board:canvas.justNow'),
          updatedAt: new Date().toISOString(),
        });
        onNotify?.(`Refreshed scrape for ${data.domain || url}`);
      } else {
        addNode({
          kind: 'website',
          title: data.title || data.domain || 'Website Summary',
          width: 350,
          height: 235,
          accentColor: '#10B981',
          sourceUrl: url,
          platform: 'web',
          scrapedDomain: data.domain,
          scrapedAtLabel: data.scrapedAtLabel || 'Scraped just now',
          content: data.summary || '',
          highlights: data.highlights || [],
        });
        onNotify?.(`Scraped ${data.domain || 'website'}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to scrape URL';
      if (!targetNodeId) setLinkError(msg);
      onNotify?.(msg);
    } finally {
      setScrapingNodeId(null);
      setIsIngestingUrl(false);
    }
  };

  const spawnIngestedUrlNode = async (url: string, ingestMode: UrlIngestMode, notes = '') => {
    setIsIngestingUrl(true);
    try {
      const resp = await aiFetch('/api/board/ingest-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          userNotes: notes,
          brandName: activeBrand.name,
          ingestMode,
        }),
      });
      const data = (await resp.json()) as {
        title?: string;
        platform?: AiBoardNode['platform'];
        canonicalUrl?: string;
        creatorHandle?: string;
        thumbnailUrl?: string;
        videoUrl?: string;
        summary?: string;
        highlights?: string[];
        whyItWorks?: string;
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Could not analyze URL');

      const cur = latestBoardRef.current;
      const requestedGroupId = pendingTargetGroupIdRef.current;
      pendingTargetGroupIdRef.current = null;
      const inspGroup =
        (requestedGroupId ? cur.groups.find((g) => g.id === requestedGroupId) : undefined) ||
        cur.groups.find((g) => g.title.toLowerCase().includes('inspir')) ||
        cur.groups[0];
      const pos = inspGroup
        ? { x: inspGroup.x + BOARD_GROUP_PAD_X, y: inspGroup.y + inspGroup.height }
        : getLeftZoneSpawnPos(BOARD_STANDARD_CARD_WIDTH, data.thumbnailUrl || data.videoUrl ? 268 : 210);
      const contentBody = [
        data.creatorHandle ? `Creator: ${data.creatorHandle}` : '',
        data.summary || '',
        data.whyItWorks ? `\nWhy it works: ${data.whyItWorks}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const nowIso = new Date().toISOString();
      const nodeId = `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newNode: AiBoardNode = {
        id: nodeId,
        kind: 'link',
        title: data.title || 'Analyzed Reference',
        width: BOARD_STANDARD_CARD_WIDTH,
        height: data.thumbnailUrl || data.videoUrl ? 268 : 210,
        accentColor: '#38bdf8',
        sourceUrl: data.canonicalUrl || url,
        ...(data.thumbnailUrl ? { thumbnailUrl: data.thumbnailUrl } : {}),
        ...(data.videoUrl ? { videoUrl: data.videoUrl } : {}),
        platform: data.platform || extractPlatformFromUrl(url),
        content: contentBody,
        highlights: data.highlights || [],
        x: pos.x,
        y: pos.y,
        zIndex: nextZIndex(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      commitBoardMutation((prev) => {
        const nextNodes = [...prev.nodes, newNode];
        if (!inspGroup) {
          return { ...prev, nodes: nextNodes, updatedAt: nowIso };
        }
        const grp = prev.groups.find((g) => g.id === inspGroup.id);
        const existingMembers = grp ? getGroupMemberNodeIds(grp, prev.nodes) : [];
        const reflowed = reflowGroupAndMembers(prev.groups, nextNodes, inspGroup.id, {
          explicitMemberIds: [...existingMembers, nodeId],
          measuredHeights: measuredNodeHeightsRef.current,
          nowIso,
        });
        return { ...prev, groups: reflowed.groups, nodes: reflowed.nodes, updatedAt: nowIso };
      });
      setSelectedNodeId(nodeId);
      setSelectedNodeIds([nodeId]);
      onNotify?.('Analyzed URL and stacked card cleanly on board');
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Unable to analyze URL.');
    } finally {
      setIsIngestingUrl(false);
    }
  };

  const handleIngestUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = linkUrlInput.trim();
    if (!url) return;
    setLinkError(null);
    if (linkIngestMode === 'landing-page') {
      await spawnScrapedWebsiteNode(url);
      if (!linkError) {
        setLinkUrlInput('');
        setLinkNotesInput('');
        setLinkModalOpen(false);
      }
      return;
    }
    await spawnIngestedUrlNode(url, linkIngestMode, linkNotesInput.trim());
    setLinkUrlInput('');
    setLinkNotesInput('');
    setLinkModalOpen(false);
  };

  const handleRunImageEditorBatch = async (node: AiBoardNode) => {
    const cfg = node.imageEditorConfig;
    if (!cfg || !cfg.prompt.trim() || imageBatchLoadingId) return;
    setImageBatchLoadingId(node.id);
    try {
      const resp = await aiFetch('/api/board/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: cfg.prompt,
          toolMode: 'create-image',
          aspectRatio: cfg.aspectRatio,
          batchCount: cfg.batchCount,
          brandVoiceBlock: `Brand: ${activeBrand.name} (${activeBrand.handle})\nStyle: ${activeBrand.voiceSummary}`,
        }),
      });
      const data = (await resp.json()) as {
        reply?: string;
        variants?: Array<{ id: string; title: string; imageDataUrl: string; summary: string }>;
        imageDataUrl?: string;
        conceptTitle?: string;
      };
      const variants =
        Array.isArray(data.variants) && data.variants.length > 0
          ? data.variants
          : Array.from({ length: Math.max(1, Math.min(4, cfg.batchCount)) }).map((_, idx) => ({
              id: `var-${Date.now()}-${idx}`,
              title: `${node.title} · Variant ${idx + 1}`,
              summary: data.reply?.slice(0, 120) || cfg.prompt.slice(0, 100),
              imageDataUrl:
                idx === 0 && data.imageDataUrl
                  ? data.imageDataUrl
                  : buildImageConceptSvgDataUrl({
                      title: node.title,
                      headline: cfg.prompt.slice(0, 34),
                      subline: `${activeBrand.name} · ${cfg.aspectRatio} · Concept #${idx + 1}`,
                      aspectRatio: cfg.aspectRatio,
                      variantIndex: idx,
                    }),
            }));

      const prevHistory = Array.isArray(cfg.history) ? cfg.history : [];
      const nextHistory =
        Array.isArray(cfg.variants) && cfg.variants.length > 0
          ? [
              {
                id: `hist-${Date.now()}`,
                prompt: cfg.prompt,
                createdAt: new Date().toLocaleTimeString(getIntlLocale(uiLanguage), { hour: '2-digit', minute: '2-digit' }),
                variants: cfg.variants,
              },
              ...prevHistory,
            ].slice(0, 6)
          : prevHistory;

      handleUpdateNode(node.id, {
        imageEditorConfig: { ...cfg, variants, history: nextHistory },
        updatedAt: new Date().toISOString(),
      });
      onNotify?.(`Generated ${variants.length} image concept variants`);
    } catch {
      onNotify?.('Unable to generate image variants');
    } finally {
      setImageBatchLoadingId(null);
    }
  };

  const ingestMultimodalFile = async (file: File, forceImagePreview = false) => {
    const mime = file.type || '';
    const lowerName = file.name.toLowerCase();
    const isVideo =
      !forceImagePreview &&
      (mime.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv|avi)$/i.test(lowerName));
    const isPdf = mime === 'application/pdf' || lowerName.endsWith('.pdf');
    const isAudio =
      !isVideo &&
      (mime.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac)$/i.test(lowerName));
    const isImage =
      forceImagePreview || mime.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(lowerName);

    // 1. Heavily compressed client-side Video Upload + Chronological Keyframe Gemini Vision Analysis
    if (isVideo) {
      setIsIngestingMedia(true);
      setUploadModalOpen(false);
      setVideoUploadProgress({
        fileName: file.name,
        stage: 'Compressing video for ultra-light storage...',
        percent: 12,
      });
      try {
        const mappedPreset: VideoCompressionPreset =
          compressionPreset === 'ultra-light' ? 'ultra' : compressionPreset;
        const compressed = await compressVideoFileForBoard(
          file,
          mappedPreset,
          (percent: number, stage: string) => {
            setVideoUploadProgress({ fileName: file.name, stage, percent });
          }
        );

        const localMediaId = compressed.localMediaId;
        if (localMediaId && compressed.playbackObjectUrl) {
          registerLocalMediaUrls([[localMediaId, compressed.playbackObjectUrl]]);
        }

        setVideoUploadProgress({
          fileName: file.name,
          stage: `AI Vision analyzing ${compressed.frames.length} keyframes...`,
          percent: 82,
        });

        let analyzedTitle = file.name.replace(/\.[^.]+$/, '');
        let analyzedContent = `Compressed video (${compressed.badgeText}, ${Math.round(compressed.durationSec)}s).`;
        let analyzedHighlights: string[] = [compressed.badgeText];

        if (compressed.frames.length > 0) {
          try {
            const resp = await aiFetch('/api/board/analyze-uploaded-video', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                fileName: file.name,
                durationSec: compressed.durationSec,
                width: compressed.width,
                height: compressed.height,
                originalBytes: compressed.originalBytes,
                compressedBytes: compressed.compressedBytes,
                compressionMode: compressed.preset,
                frames: compressed.frames,
                brandName: activeBrand.name,
              }),
            });
            if (resp.ok) {
              const data = (await resp.json()) as {
                title?: string;
                summary?: string;
                shotBreakdown?: string[];
                highlights?: string[];
                whyItWorks?: string;
                remakeIdeas?: string[];
              };
              if (data.title) analyzedTitle = data.title;
              analyzedContent = [
                data.summary || '',
                data.whyItWorks ? `Why It Works: ${data.whyItWorks}` : '',
                data.shotBreakdown?.length
                  ? `Shot Breakdown:\n${data.shotBreakdown.map((s) => `• ${s}`).join('\n')}`
                  : '',
                data.remakeIdeas?.length
                  ? `Remake Angles:\n${data.remakeIdeas.map((r) => `• ${r}`).join('\n')}`
                  : '',
              ]
                .filter(Boolean)
                .join('\n\n');
              if (Array.isArray(data.highlights) && data.highlights.length > 0) {
                analyzedHighlights = data.highlights.slice(0, 4);
              }
            }
          } catch {
            // Keep compressed video on board even if AI breakdown fails
          }
        }

        const cur = latestBoardRef.current;
        const requestedGroupId = pendingTargetGroupIdRef.current;
        pendingTargetGroupIdRef.current = null;
        const inspGroup =
          (requestedGroupId ? cur.groups.find((g) => g.id === requestedGroupId) : undefined) ||
          cur.groups.find((g) => g.title.toLowerCase().includes('inspir')) ||
          cur.groups[0];
        const spawnPos = inspGroup
          ? { x: inspGroup.x + BOARD_GROUP_PAD_X, y: inspGroup.y + inspGroup.height }
          : getLeftZoneSpawnPos(BOARD_STANDARD_CARD_WIDTH, 320);

        const nowIso = new Date().toISOString();
        const nodeId = `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const newNode: AiBoardNode = {
          id: nodeId,
          kind: 'file',
          title: analyzedTitle,
          fileName: file.name,
          width: BOARD_STANDARD_CARD_WIDTH,
          height: 320,
          accentColor: '#38bdf8',
          platform: 'instagram',
          durationSeconds: Math.round(compressed.durationSec),
          ...(compressed.posterDataUrl ? { imageDataUrl: compressed.posterDataUrl } : {}),
          ...(localMediaId ? { localMediaId } : {}),
          compressionLabel: compressed.badgeText,
          videoKeyframes: compressed.frames.slice(0, 4).map((f) => f.dataUrl),
          content: analyzedContent,
          highlights: analyzedHighlights,
          x: spawnPos.x,
          y: spawnPos.y,
          zIndex: nextZIndex(),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        commitBoardMutation((prev) => {
          const nextNodes = [...prev.nodes, newNode];
          if (!inspGroup) {
            return { ...prev, nodes: nextNodes, updatedAt: nowIso };
          }
          const grp = prev.groups.find((g) => g.id === inspGroup.id);
          const existingMembers = grp ? getGroupMemberNodeIds(grp, prev.nodes) : [];
          const reflowed = reflowGroupAndMembers(prev.groups, nextNodes, inspGroup.id, {
            explicitMemberIds: [...existingMembers, nodeId],
            measuredHeights: measuredNodeHeightsRef.current,
            nowIso,
          });
          return { ...prev, groups: reflowed.groups, nodes: reflowed.nodes, updatedAt: nowIso };
        });
        setSelectedNodeId(nodeId);
        setSelectedNodeIds([nodeId]);
        onNotify?.(
          `Uploaded & compressed "${file.name}" (${compressed.badgeText})`
        );
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Unable to compress & upload video.');
      } finally {
        setVideoUploadProgress(null);
        setIsIngestingMedia(false);
      }
      return;
    }

    if (!isPdf && !isAudio && !isImage) {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        addNode({
          kind: 'file',
          title: file.name.replace(/\.[^.]+$/, ''),
          fileName: file.name,
          width: 340,
          height: 205,
          accentColor: '#10B981',
          content: text.trim().slice(0, 5500) || `Attached "${file.name}".`,
        });
        onNotify?.(`Added "${file.name}" to board`);
      };
      reader.readAsText(file);
      return;
    }

    setIsIngestingMedia(true);
    setUploadModalOpen(false);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onloadend = () => resolve(typeof r.result === 'string' ? r.result : '');
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const base64 = dataUrl.split(',')[1] || '';
      const resolvedMime = mime || (isPdf ? 'application/pdf' : isAudio ? 'audio/mpeg' : 'image/png');
      const resp = await aiFetch('/api/board/ingest-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base64,
          mimeType: resolvedMime,
          fileName: file.name,
          brandName: activeBrand.name,
        }),
      });
      const data = (await resp.json()) as {
        title?: string;
        summary?: string;
        highlights?: string[];
        extractedText?: string;
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Could not analyze uploaded media.');
      const bodyParts = [data.summary || '', data.extractedText || ''].filter(Boolean);

      const created = isImage
        ? addNode({
            kind: 'image',
            title: data.title || file.name.replace(/\.[^.]+$/, ''),
            fileName: file.name,
            width: BOARD_STANDARD_CARD_WIDTH,
            height: 310,
            accentColor: '#EC4899',
            imageDataUrl: dataUrl,
            content: bodyParts.join('\n\n') || 'Visual reference analyzed by YouTuMax AI.',
            highlights: data.highlights || [],
          })
        : isAudio
          ? addNode({
              kind: 'voice',
              title: data.title || file.name.replace(/\.[^.]+$/, ''),
              fileName: file.name,
              width: BOARD_STANDARD_CARD_WIDTH,
              height: 230,
              accentColor: '#2BB3C0',
              content: bodyParts.join('\n\n') || 'Transcribed audio clip.',
              highlights: data.highlights || [],
            })
          : addNode({
              kind: 'file',
              title: data.title || file.name.replace(/\.[^.]+$/, ''),
              fileName: file.name,
              width: BOARD_STANDARD_CARD_WIDTH,
              height: 230,
              accentColor: '#10B981',
              content: bodyParts.join('\n\n') || `Analyzed PDF "${file.name}".`,
              highlights: data.highlights || [],
            });
      const targetGrpId = pendingTargetGroupIdRef.current;
      pendingTargetGroupIdRef.current = null;
      if (targetGrpId && created) {
        commitBoardMutation((prev) =>
          snapCardIntoGroup(prev, created.id, targetGrpId, {
            measuredHeights: measuredNodeHeightsRef.current,
          })
        );
      }
      onNotify?.(`Analyzed "${file.name}"`);
    } catch (err) {
      pendingTargetGroupIdRef.current = null;
      onNotify?.(err instanceof Error ? err.message : 'Unable to analyze uploaded file.');
    } finally {
      setIsIngestingMedia(false);
    }
  };

  // Progressive Guided Board Actions
  const handleAdvanceGuidedStep = (customSuggestion?: GuidedNextStepSuggestion | null) => {
    let addedLabel = '';
    onChangeBoard((prev) => {
      const result = appendGuidedStepToBoard({
        board: prev,
        brand: activeBrand,
        customSuggestion,
      });
      addedLabel = result.addedLabel;
      return result.board;
    });
    if (customSuggestion) {
      setAiNextStepSuggestion(null);
    }
    if (addedLabel) {
      onNotify?.(`Added & wired "${addedLabel}" into YouTuMax AI Agent`);
    }
  };

  const handleAiSuggestNextStep = async () => {
    if (isSuggestingNextStep) return;
    setIsSuggestingNextStep(true);
    setSuggestStepError(null);
    try {
      const cardSnippets = board.nodes
        .filter((n) => n.kind !== 'chat' && n.kind !== 'annotation')
        .map((n) => ({
          title: n.title,
          kind: n.kind,
          content: n.content,
        }));
      const resp = await aiFetch('/api/board/suggest-next-step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boardTitle: board.title,
          existingGroups: board.groups.map((g) => g.title),
          cardSnippets,
          brandName: activeBrand.name,
          brandNiche: activeBrand.niche,
          brandVoiceSummary: activeBrand.voiceSummary,
        }),
      });
      const data = (await resp.json()) as {
        suggestion?: GuidedNextStepSuggestion;
        error?: string;
      };
      if (!resp.ok || !data.suggestion) {
        throw new Error(data.error || 'Could not analyze board for next step suggestion.');
      }
      setAiNextStepSuggestion(data.suggestion);
    } catch (err) {
      setSuggestStepError(
        err instanceof Error ? err.message : 'Could not generate AI next-step suggestion.'
      );
    } finally {
      setIsSuggestingNextStep(false);
    }
  };

  const handleCreateReadyPostFromChat = (
    payload: ReadyProjectPayload,
    sourceChatNodeId: string
  ) => {
    onChangeBoard((prev) =>
      spawnReadyPostNodeFromChat({
        board: prev,
        readyProject: payload,
        sourceChatNodeId,
        assistantText: buildReadyProjectDisplayText(payload),
      }).board
    );
    onNotify?.(`Ready Post "${payload.title}" updated & wired for Production Studio.`);
  };

  const handleToggleVoiceRecord = async (node: AiBoardNode) => {
    if (recordingNodeId === node.id) {
      mediaRecorderRef.current?.stop();
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setRecordingNodeId(null);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      handleUpdateNode(node.id, {
        content:
          (node.content ? `${node.content}\n` : '') +
          '[Microphone unavailable in this browser — type or paste your voice thoughts directly here.]',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recordedSecondsRef.current = 0;
      setRecordingSeconds(0);
      setRecordingNodeId(node.id);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const finalSec = Math.max(1, recordedSecondsRef.current);
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 100) return;
        setTranscribingNodeId(node.id);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onloadend = () => resolve((typeof r.result === 'string' ? r.result : '').split(',')[1] || '');
            r.onerror = reject;
            r.readAsDataURL(blob);
          });
          const resp = await aiFetch('/api/board/transcribe-voice', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64: base64, mimeType: blob.type || 'audio/webm' }),
          });
          const data = (await resp.json()) as { transcript?: string; error?: string };
          if (!resp.ok) throw new Error(data.error || 'Transcription failed');
          const transcript = (data.transcript || '').trim();
          handleUpdateNode(node.id, {
            durationSeconds: finalSec,
            content: transcript
              ? node.content
                ? `${node.content}\n\n${transcript}`
                : transcript
              : node.content,
            updatedAt: new Date().toISOString(),
          });
        } catch (err) {
          handleUpdateNode(node.id, {
            durationSeconds: finalSec,
            content:
              (node.content ? `${node.content}\n\n` : '') +
              `[Transcription error: ${err instanceof Error ? err.message : 'Unable to transcribe'}]`,
          });
        } finally {
          setTranscribingNodeId(null);
        }
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      recordTimerRef.current = window.setInterval(() => {
        recordedSecondsRef.current += 1;
        setRecordingSeconds(recordedSecondsRef.current);
      }, 1000);
    } catch {
      setRecordingNodeId(null);
    }
  };

  const handleToggleDirectDictation = (node: AiBoardNode) => {
    if (dictatingNodeId === node.id) {
      try {
        dictationSpeechRef.current?.stop?.();
      } catch {
        // ignore
      }
      setDictatingNodeId(null);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      void handleToggleVoiceRecord(node);
      return;
    }

    const baseContent = (node.content || '').trimEnd();
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = getIntlLocale(uiLanguage);
      rec.onresult = (ev) => {
        let spoken = '';
        for (let i = 0; i < ev.results.length; i++) {
          spoken += (ev.results[i][0]?.transcript || '') + ' ';
        }
        const cleaned = spoken.trim();
        if (cleaned) {
          handleUpdateNode(node.id, {
            content: baseContent ? `${baseContent}\n${cleaned}` : cleaned,
          });
        }
      };
      rec.onerror = () => {
        setDictatingNodeId(null);
      };
      rec.onend = () => {
        setDictatingNodeId(null);
      };
      dictationSpeechRef.current = rec;
      setDictatingNodeId(node.id);
      rec.start();
    } catch {
      setDictatingNodeId(null);
      void handleToggleVoiceRecord(node);
    }
  };

  const handleAttachFileToNode = async (nodeId: string, file: File) => {
    const targetNode = board.nodes.find((n) => n.id === nodeId);
    if (!targetNode) return;
    const mime = (file.type || '').toLowerCase();
    const lower = file.name.toLowerCase();
    const kind: AiBoardCardAttachment['kind'] =
      mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(lower)
        ? 'audio'
        : mime.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(lower)
          ? 'video'
          : mime.startsWith('image/') || /\.(png|jpg|jpeg|webp|gif)$/i.test(lower)
            ? 'image'
            : 'document';

    const localMediaId = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      await saveCompressedMediaBlob(localMediaId, file);
      const objectUrl = URL.createObjectURL(file);
      registerLocalMediaUrls([[localMediaId, objectUrl]]);
    } catch {
      // Fallback gracefully if IndexedDB unavailable
    }

    let previewDataUrl: string | undefined;
    if (kind === 'image' && file.size <= 90_000) {
      previewDataUrl = await new Promise<string | undefined>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(file);
      });
    }

    const attachment: AiBoardCardAttachment = {
      id: localMediaId,
      kind,
      name: file.name,
      mimeType: mime || 'application/octet-stream',
      sizeBytes: file.size,
      localMediaId,
      ...(previewDataUrl ? { previewDataUrl } : {}),
      createdAt: new Date().toISOString(),
    };

    const existing = targetNode.attachments || [];
    const nextHeight = Math.min(820, Math.max(targetNode.height, 210) + (kind === 'audio' ? 76 : 58));
    handleUpdateNode(nodeId, {
      attachments: [...existing, attachment],
      height: nextHeight,
    });
    onNotify?.(
      kind === 'audio'
        ? `Attached music inspiration "${file.name}" to "${targetNode.title}"`
        : `Attached "${file.name}" to "${targetNode.title}"`
    );
  };

  const handleRemoveAttachment = (node: AiBoardNode, attachmentId: string) => {
    const remaining = (node.attachments || []).filter((a) => a.id !== attachmentId);
    const shrunkHeight = Math.max(170, node.height - 54);
    handleUpdateNode(node.id, {
      attachments: remaining,
      height: shrunkHeight,
    });
  };

  const handleAnalyzeAttachment = async (node: AiBoardNode, att: AiBoardCardAttachment) => {
    const srcUrl = (att.localMediaId ? localMediaUrls[att.localMediaId] : '') || att.previewDataUrl || '';
    if (!srcUrl || analyzingAttachmentId === att.id) return;
    setAnalyzingAttachmentId(att.id);
    try {
      const respBlob = await fetch(srcUrl);
      const blob = await respBlob.blob();
      if (blob.size > 9_500_000) {
        onNotify?.('Audio/file exceeds 9.5MB limit for AI analysis.');
        return;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onloadend = () => resolve(typeof r.result === 'string' ? r.result : '');
        r.onerror = reject;
        r.readAsDataURL(blob);
      });
      const base64 = dataUrl.split(',')[1] || '';
      const resp = await aiFetch('/api/board/ingest-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base64,
          mimeType: att.mimeType || blob.type || 'audio/mpeg',
          fileName: att.name,
          brandName: activeBrand.name,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { summary?: string; error?: string };
      if (!resp.ok || !data.summary) throw new Error(data.error || 'Could not analyze file.');
      const nextAttachments = (node.attachments || []).map((item) =>
        item.id === att.id ? { ...item, aiSummary: data.summary } : item
      );
      handleUpdateNode(node.id, {
        attachments: nextAttachments,
        content: node.content
          ? `${node.content}\n\n[Sonic / File Inspiration: ${att.name}]\n${data.summary}`
          : `[Sonic / File Inspiration: ${att.name}]\n${data.summary}`,
        height: Math.min(840, Math.max(node.height, 260) + 65),
      });
      onNotify?.(`Analyzed "${att.name}" into card notes`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to analyze attachment.');
    } finally {
      setAnalyzingAttachmentId(null);
    }
  };

  const handleNodeToMindmap = async (sourceNode: AiBoardNode) => {
    if (mindmapLoadingId) return;
    const liveSource =
      latestBoardRef.current.nodes.find((n) => n.id === sourceNode.id) || sourceNode;
    setMindmapLoadingId(liveSource.id);
    // Flush/cancel any pending debounced board PUT so the source note cannot revert mid-generation
    onChangeBoard((prev) => prev, { immediate: true });
    try {
      const resp = await aiFetch('/api/board/mindmap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: liveSource.title,
          sourceContent: [
            liveSource.content,
            liveSource.highlights?.join('\n') || '',
            liveSource.sourceUrl || '',
          ]
            .filter(Boolean)
            .join('\n'),
          brandName: activeBrand.name,
          ecoMode: ultraEcoMode,
        }),
      });
      const data = (await resp.json()) as { mindmap?: MindmapStructure; error?: string };
      if (!resp.ok || !data.mindmap) throw new Error(data.error || 'Could not generate mindmap.');
      const curBoard = latestBoardRef.current;
      const refreshedSource =
        curBoard.nodes.find((n) => n.id === liveSource.id) || liveSource;
      const rightmostEdge = Math.max(
        refreshedSource.x + refreshedSource.width,
        ...curBoard.nodes.map((n) => n.x + n.width),
        ...curBoard.groups.map((g) => g.x + g.width)
      );
      const { nodes: mmNodes, edges: mmEdges } = buildMindmapNodesAndEdges({
        mindmap: data.mindmap,
        anchorX: rightmostEdge + 96,
        anchorY: Math.max(64, refreshedSource.y),
        baseZIndex: nextZIndex(),
        chatNodeId: curBoard.nodes.find((n) => n.kind === 'chat')?.id || chatNodes[0]?.id,
      });
      const el = containerRef.current;
      const rect = el?.getBoundingClientRect();
      const viewW = el?.clientWidth || rect?.width || 1100;
      const viewH = el?.clientHeight || rect?.height || 700;
      commitBoardMutation(
        (prev) => {
          const nextBoard: AiBoard = {
            ...prev,
            updatedAt: new Date().toISOString(),
            nodes: [...prev.nodes, ...mmNodes],
            edges: [...prev.edges, ...mmEdges],
          };
          const fitted = computeBoardFitViewport(nextBoard, viewW, viewH);
          return { ...nextBoard, viewport: fitted };
        },
        { immediate: true }
      );
      onNotify?.('Generated branching mindmap on board');
    } catch {
      // handled silently
    } finally {
      setMindmapLoadingId(null);
    }
  };

  const handleSpawnOutputCard = (params: {
    title: string;
    content: string;
    outputFormat?: AiBoardNode['outputFormat'];
    imageDataUrl?: string;
    nearNode: AiBoardNode;
  }) => {
    const outH = params.imageDataUrl ? 320 : 260;
    const rightPos = getRightZoneSpawnPos(360, outH);
    addNode(
      {
        kind: params.imageDataUrl ? 'image' : 'output',
        title: params.title,
        width: 360,
        height: outH,
        accentColor: '#38bdf8',
        content: params.content,
        outputFormat: params.outputFormat,
        imageDataUrl: params.imageDataUrl,
      },
      rightPos
    );
    onNotify?.('Saved AI output card to Right Zone');
  };

  const handleSpawnMindmapFromChat = (mindmap: MindmapStructure, nearNode: AiBoardNode) => {
    const { nodes: mmNodes, edges: mmEdges } = buildMindmapNodesAndEdges({
      mindmap,
      anchorX: nearNode.x + nearNode.width + BOARD_ZONE_GAP_X,
      anchorY: nearNode.y,
      baseZIndex: nextZIndex(),
      chatNodeId: nearNode.id,
    });
    commitBoardMutation((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      nodes: [...prev.nodes, ...mmNodes],
      edges: [...prev.edges, ...mmEdges],
    }));
    onNotify?.('Dropped mindmap branches onto board');
  };

  const renderedEdges = useMemo(() => {
    const nodeMap = new Map(board.nodes.map((n) => [n.id, n]));
    const groupMap = new Map(board.groups.map((g) => [g.id, g]));
    const cleanEdges = computeCanvasRenderEdges(board);
    return cleanEdges
      .map((edge) => {
        const target = nodeMap.get(edge.targetId);
        if (!target) return null;
        let sx = 0;
        let sy = 0;
        let sourceLabel = edge.label || 'Wired Context';
        if (edge.sourceType === 'group') {
          const grp = groupMap.get(edge.sourceId);
          if (!grp) return null;
          const grpH = grp.collapsed ? 48 : grp.height;
          sx = grp.x + grp.width;
          sy = grp.y + grpH / 2;
          sourceLabel = grp.title;
        } else {
          const src = nodeMap.get(edge.sourceId);
          if (!src) return null;
          const srcH = getBoardNodeVisualHeight(src, measuredNodeHeightsRef.current);
          sx = src.x + src.width;
          sy = src.y + srcH / 2;
          sourceLabel = src.title;
        }
        const tx = target.x;
        const ty = target.y + (target.height || 620) / 2;
        const dx = Math.max(60, Math.abs(tx - sx) * 0.45);
        const path = `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`;
        const midX = (sx + tx) / 2;
        const midY = (sy + ty) / 2;
        const isActiveFlow = !edge.isPaused && Boolean(generatingChatIds[target.id]);
        return { edge, path, sourceLabel, midX, midY, isActiveFlow };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [board, generatingChatIds]);

  const isSourceWiredToPrimary = (sourceId: string, sourceType: 'node' | 'group') => {
    const primaryChat = chatNodes[0];
    if (!primaryChat) return false;
    return board.edges.some(
      (e) => e.sourceId === sourceId && e.sourceType === sourceType && e.targetId === primaryChat.id
    );
  };

  const wiredCount =
    board.groups.filter((g) => isSourceWiredToPrimary(g.id, 'group')).length +
    sourceNodes.filter((n) => isSourceWiredToPrimary(n.id, 'node')).length;

  const searchMatches = useMemo(() => {
    if (!boardSearchQuery.trim()) return [];
    return filterBoardNodesByQuery(board, boardSearchQuery).slice(0, 8);
  }, [board, boardSearchQuery]);

  const hiddenCollapsedNodeIds = useMemo(() => {
    const hidden = new Set<string>();
    for (const g of board.groups) {
      if (g.collapsed) {
        getGroupMemberNodeIds(g, board.nodes).forEach((id) => hidden.add(id));
      }
    }
    return hidden;
  }, [board.groups, board.nodes]);

  const fullscreenNode = useMemo(
    () => (fullscreenNodeId ? board.nodes.find((n) => n.id === fullscreenNodeId) || null : null),
    [board.nodes, fullscreenNodeId]
  );

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,.mp4,.mov,.webm,.m4v,.pdf,.txt,.md,.csv,.json,.srt,.vtt,audio/*,image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void ingestMultimodalFile(f, false);
          e.target.value = '';
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void ingestMultimodalFile(f, true);
          e.target.value = '';
        }}
      />

      {mobileTab !== 'canvas' && (
        <AiBoardMobileView
          board={board}
          brands={brands}
          activeBrand={activeBrand}
          mobileTab={mobileTab}
          onChangeMobileTab={setMobileTab}
          customPrompts={customPrompts}
          pinnedPromptIds={pinnedPromptIds}
          ultraEcoMode={ultraEcoMode}
          pendingPrompt={pendingPrompt}
          onConsumePendingPrompt={onConsumePendingPrompt}
          recordingNodeId={recordingNodeId}
          recordingSeconds={recordingSeconds}
          transcribingNodeId={transcribingNodeId}
          mindmapLoadingId={mindmapLoadingId}
          isIngestingMedia={isIngestingMedia}
          isSourceWiredToPrimary={isSourceWiredToPrimary}
          onToggleDirectWire={handleToggleDirectWire}
          onUpdateNode={handleUpdateNode}
          onDeleteNode={handleDeleteNode}
          onDuplicateNode={handleDuplicateNode}
          onDeleteGroup={handleDeleteGroup}
          onUpdateGroupTitle={handleUpdateGroupTitle}
          onToggleVoiceRecord={(n) => void handleToggleVoiceRecord(n)}
          onNodeToMindmap={(n) => void handleNodeToMindmap(n)}
          onAddLink={() => setLinkModalOpen(true)}
          onAddVoice={handleAddVoiceCard}
          onAddNote={() => handleAddNote()}
          onAddNoteToGroup={handleAddNoteToGroup}
          onAddMedia={() => fileInputRef.current?.click()}
          onAddGroup={handleAddGroup}
          onAddChatNode={handleAddChatNode}
          onForkChat={handleForkChat}
          onSpawnOutputCard={handleSpawnOutputCard}
          onSpawnMindmap={handleSpawnMindmapFromChat}
          onSaveToVault={onSaveToVault}
          onSendToScriptStudio={onSendToScriptStudio}
          onSendToCarouselStudio={onSendToCarouselStudio}
          onOpenRepurposeWithText={onOpenRepurposeWithText}
          onCreateReadyPostFromChat={handleCreateReadyPostFromChat}
          onGeneratingStateChange={(cid, gen) =>
            setGeneratingChatIds((prev) => ({ ...prev, [cid]: gen }))
          }
          cameraGear={cameraGear}
          copilotOpen={copilotOpen}
          onToggleCopilot={onToggleCopilot}
          embeddedAgentChat={embeddedAgentChat}
          onOpenMobileLibrary={onOpenMobileLibrary}
        />
      )}

      {mobileTab === 'canvas' && (
        <AiBoardMobileSegmentedBar
          mobileTab={mobileTab}
          onChangeMobileTab={setMobileTab}
          sourceCount={sourceNodes.length}
          wiredCount={wiredCount}
          copilotOpen={copilotOpen}
          onToggleCopilot={onToggleCopilot}
          useEmbeddedAgentTab={Boolean(embeddedAgentChat)}
          onOpenMobileLibrary={onOpenMobileLibrary}
        />
      )}

      {/* Infinite Spatial Canvas */}
      <div
        ref={containerRef}
        data-testid="ai-board-canvas"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        onContextMenu={(e) => {
          if (!(e.target as HTMLElement).closest('.ab-card')) {
            e.preventDefault();
          }
        }}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('.ab-card, .ab-group, .ab-toolbar')) return;
          const pt = screenToWorld(e.clientX, e.clientY);
          handleAddNote({ x: Math.round(pt.x - 160), y: Math.round(pt.y - 80) });
        }}
        className={`${
          mobileTab === 'canvas' ? 'flex' : 'hidden md:flex'
        } relative flex-1 min-h-0 overflow-hidden select-none touch-none ${
          mode === 'pan' || spacePressed ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
        }`}
        style={{
          backgroundColor: 'var(--ab-canvas-bg)',
          backgroundImage: 'radial-gradient(var(--ab-grid-dot) 1.25px, transparent 1.25px)',
          backgroundSize: `${Math.max(14, Math.round(24 * viewport.zoom))}px ${Math.max(14, Math.round(24 * viewport.zoom))}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        }}
      >
        <input
          ref={cardAttachInputRef}
          type="file"
          accept="audio/*,image/*,video/*,.pdf,.txt,.md,.csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            const nodeId = pendingAttachNodeIdRef.current;
            if (file && nodeId) {
              void handleAttachFileToNode(nodeId, file);
            }
            pendingAttachNodeIdRef.current = null;
            e.target.value = '';
          }}
        />
        {(isIngestingMedia || isIngestingUrl) && (
          <div
            className={`ab-toolbar absolute top-3 md:top-[116px] left-1/2 -translate-x-1/2 ${LAYER_CLASS.CANVAS_HUD} px-4 py-2 rounded-xl border border-[var(--ab-accent)] shadow-xl flex items-center gap-2 text-xs font-medium`}
            style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ab-accent)]" />{tUi('board:canvas.youtumaxAiIsAnalyzingYour')}{' '}{isIngestingUrl ? tUi('board:auto.pastedUrl') : tUi('board:auto.pdfAudioOrImage')}...
          </div>
        )}

        {/* Mobile-Only Top-Left Search (separated cleanly from top-right zoom pill) */}
        <div
          className={`ab-toolbar md:hidden absolute top-3 left-3 ${LAYER_CLASS.CANVAS_HUD} flex items-center gap-1.5`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div ref={searchAnchorRef} className="relative">
            {searchOpen ? (
              <div
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--ab-accent)] shadow-lg"
                style={{ backgroundColor: 'var(--ab-surface)' }}
              >
                <Search className="w-3.5 h-3.5 text-[var(--ab-accent)] shrink-0" />
                <input
                  ref={searchInputRef}
                  data-testid="ai-board-search-input"
                  value={boardSearchQuery}
                  onChange={(e) => setBoardSearchQuery(e.target.value)}
                  placeholder={tUi('board:canvas.findCardOnBoard')}
                  className="bg-transparent text-xs text-[var(--ab-text)] focus:outline-none w-40 sm:w-48"
                />
                <button
                  type="button"
                  aria-label={tUi('board:canvas.closeBoardSearch')}
                  onClick={() => {
                    setSearchOpen(false);
                    setBoardSearchQuery('');
                  }}
                  className="text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="ai-board-search-btn"
                title={tUi('board:canvas.searchCardsOnBoardF')}
                aria-label={tUi('board:canvas.searchCardsOnBoard')}
                onClick={() => {
                  setSearchOpen(true);
                  window.setTimeout(() => searchInputRef.current?.focus(), 30);
                }}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--ab-border)] text-xs font-medium text-[var(--ab-muted)] hover:text-[var(--ab-text)] shadow-lg cursor-pointer"
                style={{ backgroundColor: 'var(--ab-surface)' }}
              >
                <Search className="w-4 h-4" />
              </button>
            )}

            <AnchoredPopover
              isOpen={Boolean(searchOpen && boardSearchQuery.trim())}
              anchorRef={searchAnchorRef}
              onClose={() => {
                setSearchOpen(false);
                setBoardSearchQuery('');
              }}
              overlayId="canvas-search-results"
              preferredAlign="end"
              preferredSide="bottom"
              estimatedWidth={256}
              estimatedHeight={240}
              className="w-64 rounded-xl border border-[var(--ab-border)] shadow-2xl"
              style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
              ariaLabel={tUi('board:ariaLabels.boardSearchResults')}
            >
              {searchMatches.length === 0 ? (
                <div className="px-3 py-2.5 text-xs text-[var(--ab-muted)]">{tUi('board:canvas.noMatchingCardsFound')}</div>
              ) : (
                <div className="py-1">
                  {searchMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        handleCenterOnNode(m);
                        setSearchOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-[var(--ab-accent-soft)] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-xs font-medium truncate">{m.title}</span>
                      <span className="text-[10px] font-mono uppercase text-[var(--ab-muted)] shrink-0">
                        {m.kind}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </AnchoredPopover>
          </div>

          <div
            className="hidden sm:flex items-center gap-0.5 p-1 rounded-xl border border-[var(--ab-border)] shadow-lg"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            {onSaveAsTemplate && (
              <button
                type="button"
                data-testid="ai-board-save-template-btn"
                title={tUi('board:canvas.saveBoardAsTemplate')}
                onClick={onSaveAsTemplate}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap"
              >
                <LayoutTemplate className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              data-testid="ai-board-export-md-btn"
              title={tUi('board:canvas.exportBoardToMarkdownMd')}
              onClick={handleExportMarkdown}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Desktop-Only Safe-Zone Floating Board Card Search (Top-Left below Board Identity pill — zero overlap with Top-Center or Top-Right global chrome) */}
        {searchOpen && (
          <div
            data-testid="desktop-board-card-search"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className={`ab-toolbar hidden md:flex flex-col absolute ${
              isBoardFullscreen
                ? 'top-[62px] left-5'
                : 'md:top-[110px] md:left-[140px] xl:top-[62px] xl:left-[164px]'
            } z-40 w-72 rounded-2xl border overflow-hidden ${canvasGlassClass}`}
          >
            <div className="flex items-center gap-2 px-3 py-2 border-b border-white/[0.08]">
              <Search className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
              <input
                ref={desktopSearchInputRef}
                data-testid="desktop-board-search-input"
                value={boardSearchQuery}
                onChange={(e) => setBoardSearchQuery(e.target.value)}
                placeholder={tUi('board:canvas.findCardOnThisBoard')}
                className="bg-transparent text-xs flex-1 focus:outline-none placeholder:opacity-50"
              />
              <button
                type="button"
                aria-label={tUi('board:canvas.closeBoardSearch')}
                onClick={() => {
                  setSearchOpen(false);
                  setBoardSearchQuery('');
                }}
                className="p-0.5 rounded-md opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {boardSearchQuery.trim() ? (
              <div className="max-h-56 overflow-y-auto py-1">
                {searchMatches.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs opacity-60">{tUi('board:canvas.noMatchingCardsFound')}</div>
                ) : (
                  searchMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        handleCenterOnNode(m);
                        setSearchOpen(false);
                        setBoardSearchQuery('');
                      }}
                      className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="text-xs font-medium truncate">{m.title}</span>
                      <span className="text-[10px] font-mono uppercase opacity-55 shrink-0">
                        {m.kind}
                      </span>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div className="px-3 py-2 text-[11px] opacity-60">{tUi('board:canvas.typeACardTitleNoteOr')}{' '}</div>
            )}
          </div>
        )}

        {/* Multi-Select Bulk Action Bar */}
        {selectedNodeIds.length > 1 && (
          <div
            data-testid="canvas-multi-select-bar"
            onPointerDown={(e) => e.stopPropagation()}
            className={`ab-toolbar absolute top-3 md:top-[116px] left-1/2 -translate-x-1/2 ${LAYER_CLASS.CANVAS_HUD} flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--ab-accent)] shadow-2xl text-xs font-semibold`}
            style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
          >
            <span className="text-[var(--ab-accent)] tabular-nums pr-1">{selectedNodeIds.length}{' '}{tUi('board:canvas.selected')}</span>
            <button
              type="button"
              onClick={handleGroupSelectedNodes}
              className="px-2.5 py-1 rounded-lg border border-[var(--ab-border)] hover:border-[var(--ab-accent)] cursor-pointer inline-flex items-center gap-1"
            >
              <FolderPlus className="w-3.5 h-3.5" />{' '}{tUi('board:canvas.group')}{' '}</button>
            <button
              type="button"
              onClick={handleDuplicateSelectedNodes}
              className="px-2.5 py-1 rounded-lg border border-[var(--ab-border)] hover:border-[var(--ab-accent)] cursor-pointer inline-flex items-center gap-1"
            >
              <Copy className="w-3.5 h-3.5" />{' '}{tUi('board:canvas.duplicate')}{' '}</button>
            <button
              type="button"
              onClick={handleDeleteSelectedNodes}
              className="px-2.5 py-1 rounded-lg border border-rose-500/40 text-rose-400 hover:bg-rose-500/10 cursor-pointer inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />{' '}{tUi('board:canvas.delete')}{' '}</button>
            <button
              type="button"
              onClick={() => setSelectedNodeIds([])}
              className="p-1 text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
              aria-label={tUi('board:canvas.clearSelection')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Infinite World Container */}
        <div
          className={`ab-canvas-world absolute left-0 top-0 origin-top-left ${LAYER_CLASS.CANVAS_NODES}`}
          style={{
            transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.zoom})`,
          }}
        >
          {/* 1. Groups Layer (Luxury Monochrome Glass Frames + Drop Zone Highlight + Direct Note Creation) */}
          {board.groups.map((group) => {
            const memberCount = getGroupMemberNodeIds(group, board.nodes).length;
            const wired = isSourceWiredToPrimary(group.id, 'group');
            const isCollapsed = Boolean(group.collapsed);
            const isDropTarget = hoveredDropGroupId === group.id;
            const isGroupHovered = hoveredSourceKey === `group:${group.id}`;
            const isGroupSelected = selectedGroupId === group.id;
            const showGroupActions =
              isGroupHovered || isGroupSelected || focusedGroupId === group.id;
            return (
              <div
                key={group.id}
                data-testid={`ai-board-group-${group.id}`}
                data-group-actions-visible={showGroupActions ? 'true' : 'false'}
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') {
                    setHoveredSourceKey(`group:${group.id}`);
                  }
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType !== 'touch') {
                    setHoveredSourceKey((cur) => (cur === `group:${group.id}` ? null : cur));
                  }
                }}
                onFocus={() => setFocusedGroupId(group.id)}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setFocusedGroupId((cur) => (cur === group.id ? null : cur));
                  }
                }}
                onDoubleClick={(e) => {
                  if ((e.target as HTMLElement).closest('input, button, textarea, .ab-card, .ab-toolbar')) {
                    return;
                  }
                  e.stopPropagation();
                  handleAddNoteToGroup(group.id);
                }}
                className="ab-group group/grp absolute rounded-2xl border transition-colors duration-150"
                style={{
                  left: group.x,
                  top: group.y,
                  width: group.width,
                  height: isCollapsed ? 48 : group.height,
                  borderColor: isDropTarget
                    ? '#FFFFFF'
                    : isGroupHovered || isGroupSelected
                      ? 'rgba(255, 255, 255, 0.28)'
                      : sanitizeObsidianBoardAccentColor(group.accentColor) === '#2A2D35'
                        ? '#2A2D35'
                        : 'var(--ab-group-border)',
                  backgroundColor: isDropTarget ? 'rgba(255, 255, 255, 0.05)' : 'var(--ab-group-bg)',
                  boxShadow: isDropTarget ? '0 0 0 1px rgba(255, 255, 255, 0.28)' : undefined,
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setSelectedGroupId(group.id);
                  setSelectedNodeId(null);
                  setSelectedNodeIds([]);
                  emitGroupContext(group);
                }}
              >
                <div
                  onPointerDown={(e) => handleStartDragGroup(group, e)}
                  className={`flex items-center justify-between gap-2 px-3 ${
                    isCollapsed ? 'h-[48px] rounded-2xl' : 'h-[44px] rounded-t-2xl'
                  } cursor-grab active:cursor-grabbing`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <button
                      type="button"
                      data-testid={`ai-board-group-collapse-${group.id}`}
                      title={isCollapsed ? tUi('board:auto.expandGroup') : tUi('board:auto.collapseGroup')}
                      aria-label={isCollapsed ? tUi('board:auto.expandGroup2', { v1: group.title }) : tUi('board:auto.collapseGroup2', { v1: group.title })}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => {
                        const willExpand = Boolean(group.collapsed);
                        onChangeBoard((prev) => {
                          const toggledGroups = prev.groups.map((g) =>
                            g.id === group.id ? { ...g, collapsed: !g.collapsed } : g
                          );
                          if (!willExpand) {
                            return { ...prev, groups: toggledGroups };
                          }
                          const reflowed = reflowGroupAndMembers(toggledGroups, prev.nodes, group.id, {
                            measuredHeights: measuredNodeHeightsRef.current,
                          });
                          return { ...prev, groups: reflowed.groups, nodes: reflowed.nodes };
                        });
                      }}
                      className="p-1 rounded-md text-[var(--ab-muted)] hover:text-[var(--ab-text)] hover:bg-white/[0.06] cursor-pointer shrink-0"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <div className="relative shrink-0" onPointerDown={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        aria-label={tUi('board:canvas.changeGroupIcon')}
                        onClick={(e) => {
                          activeEmojiAnchorRef.current = e.currentTarget;
                          setGroupEmojiOpenId((cur) => (cur === group.id ? null : group.id));
                        }}
                        className="w-6 h-6 rounded-md flex items-center justify-center text-sm hover:bg-white/[0.06] cursor-pointer"
                      >
                        {group.icon || '📁'}
                      </button>
                    </div>
                    <div className="min-w-0 flex-1 flex items-center gap-1.5">
                      <input
                        type="text"
                        aria-label={tUi('board:canvas.groupTitle')}
                        value={group.title}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => handleUpdateGroupTitle(group.id, e.target.value)}
                        className="bg-transparent font-semibold text-xs sm:text-[13px] leading-snug text-[var(--ab-text)] focus:outline-none min-w-0 flex-1 truncate"
                      />
                      <span className="text-[10px] font-mono tabular-nums text-[var(--ab-muted)] shrink-0">
                        {tUi('board:canvas.cardsCount', { count: memberCount })}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
                    {showGroupActions ? (
                      <>
                        <button
                          type="button"
                          data-testid={`ai-board-group-add-note-${group.id}`}
                          title={tUi('board:canvas.addNoteToGroup')}
                          aria-label={tUi('board:auto.addNoteTo', { v1: group.title })}
                          onClick={() => handleAddNoteToGroup(group.id)}
                          className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[10px] font-medium border border-[var(--ab-border)] bg-[var(--ab-surface)] text-[var(--ab-muted)] hover:text-[#38bdf8] hover:border-[#38bdf8]/50 cursor-pointer whitespace-nowrap transition-colors"
                        >
                          <Plus className="w-2.5 h-2.5" />
                          <span>{tUi('board:canvas.note')}</span>
                        </button>
                        {chatNodes.length > 0 && (
                          <button
                            type="button"
                            title={wired ? tUi('board:auto.connectedToAiChatClick') : tUi('board:auto.connectGroupContextToAi')}
                            onClick={() => handleToggleDirectWire(group.id, 'group', group.title)}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-medium border cursor-pointer whitespace-nowrap transition-colors ${
                              wired
                                ? 'border-[#38bdf8]/55 text-[#38bdf8] bg-[#38bdf8]/10'
                                : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)] bg-[var(--ab-surface)]'
                            }`}
                          >
                            {wired ? tUi('board:auto.linked') : 'Link AI'}
                          </button>
                        )}
                        <div
                          data-testid={`ai-board-group-toolbar-${group.id}`}
                          className="absolute right-2 -top-9 pb-1.5 z-20"
                        >
                          <div
                            className="flex items-center gap-0.5 rounded-lg border border-[var(--ab-card-border)] px-1 py-0.5 shadow-lg"
                            style={{ backgroundColor: 'var(--ab-surface)' }}
                          >
                            <button
                              type="button"
                              title={tUi('board:canvas.reflowFitGroupAroundCards')}
                              onClick={() => handleFitGroupBox(group.id)}
                              className="p-1 rounded text-[var(--ab-muted)] hover:text-[var(--ab-accent)] cursor-pointer"
                            >
                              <Scan className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title={tUi('board:canvas.saveGroupSnapshotToVault')}
                              onClick={() => {
                                const members = board.nodes.filter((n) =>
                                  getGroupMemberNodeIds(group, board.nodes).includes(n.id)
                                );
                                onSaveToVault({
                                  title: group.title,
                                  kind: 'group',
                                  content:
                                    members.map((m) => `### ${m.title}\n${m.content}`).join('\n\n') ||
                                    group.subtitle ||
                                    group.title,
                                });
                              }}
                              className="p-1 rounded text-[var(--ab-muted)] hover:text-[var(--ab-accent)] cursor-pointer"
                            >
                              <BookmarkPlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title={tUi('board:canvas.ungroupKeepCardsOnCanvas')}
                              onClick={() => handleUngroup(group.id)}
                              className="p-1 rounded text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                            >
                              <Ungroup className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={tUi('board:auto.deleteGroup', { v1: group.title })}
                              onClick={() => handleDeleteGroup(group.id)}
                              className="p-1 rounded text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </>
                    ) : wired ? (
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full bg-[#FFFFFF] shrink-0"
                      />
                    ) : null}
                  </div>
                </div>

                {/* Clean Empty-Group Action State */}
                {!isCollapsed && memberCount === 0 && (
                  <div
                    data-testid={`ai-board-group-empty-state-${group.id}`}
                    className="absolute inset-x-4 top-[52px] bottom-4 rounded-xl border border-dashed border-white/[0.08] bg-white/[0.015] flex flex-col items-center justify-center text-center px-4 gap-2.5"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      data-testid={`ai-board-group-empty-add-note-${group.id}`}
                      onClick={() => handleAddNoteToGroup(group.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[#38bdf8]/45 bg-[#38bdf8]/10 hover:bg-[#38bdf8]/20 text-xs font-medium text-[#E9EEF2] cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />
                      <span>{tUi('board:canvas.addNote')}</span>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          pendingTargetGroupIdRef.current = group.id;
                          setLinkIngestMode('auto');
                          setLinkModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:border-white/[0.18] text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors"
                      >
                        <Link2 className="w-3 h-3" />
                        <span>{tUi('board:canvas.pasteLink')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          pendingTargetGroupIdRef.current = group.id;
                          setUploadModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:border-white/[0.18] text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors"
                      >
                        <Upload className="w-3 h-3" />
                        <span>{tUi('board:canvas.media')}</span>
                      </button>
                    </div>
                    <div className="text-[11px] text-zinc-500">{tUi('board:canvas.orDoubleClickAnywhereInside')}{' '}</div>
                  </div>
                )}

                {/* Group Output Connector Port (Contextual reveal unless wired/targeted) */}
                {(wired || showGroupActions || isDropTarget) && (
                  <button
                    type="button"
                    aria-label={tUi('board:auto.dragWireFromGroup', { v1: group.title })}
                    title={tUi('board:canvas.dragToAiChatInputPort')}
                    onPointerDown={(e) =>
                      handleStartWireFrom(
                        group.id,
                        'group',
                        group.title,
                        group.x + group.width,
                        group.y + (isCollapsed ? 24 : group.height / 2),
                        e
                      )
                    }
                    className={`absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border flex items-center justify-center shadow cursor-crosshair hover:scale-110 transition-all ${
                      wired || isGroupHovered || isGroupSelected || isDropTarget
                        ? 'border-[#38bdf8] bg-[#38bdf8] text-[#0B0C0E]'
                        : 'border-[var(--ab-card-border)] bg-[var(--ab-surface-elevated)] text-[var(--ab-muted)]'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                )}

                {!isCollapsed && showGroupActions && (
                  <div
                    onPointerDown={(e) => handleStartResize('group', group.id, group.width, group.height, e)}
                    className="absolute right-1 bottom-1 w-4 h-4 cursor-nwse-resize opacity-50 hover:opacity-100 flex items-end justify-end p-0.5"
                  >
                    <div className="w-2.5 h-2.5 border-r-2 border-b-2 border-[var(--ab-muted)] rounded-br-sm" />
                  </div>
                )}
              </div>
            );
          })}

          {/* 2. SVG Bezier Trunk Wiring Layer (Hairline Curves + Hover-Only Controls) */}
          <svg className="absolute left-0 top-0 overflow-visible pointer-events-none" width="1" height="1">
            {renderedEdges.map(({ edge, path, sourceLabel, midX, midY, isActiveFlow }) => {
              const isPaused = Boolean(edge.isPaused);
              const isHovered = hoveredEdgeId === edge.id;
              const isSourceHighlighted =
                hoveredSourceKey === `${edge.sourceType}:${edge.sourceId}`;
              const isHighlighted = isHovered || isSourceHighlighted || isActiveFlow;
              const labelText = `${isPaused ? 'Paused · ' : ''}${sourceLabel.slice(0, 22)}`;
              const pillW = Math.max(118, Math.round(labelText.length * 6.2 + 46));
              return (
                <g
                  key={edge.id}
                  data-testid={`ai-board-wire-${edge.id}`}
                  className="pointer-events-auto"
                  onMouseEnter={() => setHoveredEdgeId(edge.id)}
                  onMouseLeave={() => setHoveredEdgeId((cur) => (cur === edge.id ? null : cur))}
                >
                  <path
                    d={path}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    className="cursor-pointer"
                  />
                  <path
                    d={path}
                    fill="none"
                    stroke={isHighlighted ? 'var(--ab-accent)' : 'var(--ab-wire-default)'}
                    strokeWidth={isHighlighted ? 2 : 1.5}
                    strokeDasharray={isPaused ? '5 5' : isActiveFlow ? '8 5' : undefined}
                    opacity={isPaused ? 0.45 : isHighlighted ? 0.95 : 0.72}
                    className={isActiveFlow ? 'animate-pulse' : ''}
                  />
                  {isHovered && (
                    <g transform={`translate(${midX}, ${midY})`}>
                      <rect
                        x={-pillW / 2}
                        y="-13"
                        width={pillW}
                        height="26"
                        rx="8"
                        fill="var(--ab-surface)"
                        stroke="var(--ab-accent)"
                        strokeWidth="1"
                      />
                      <text
                        x={-16}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="var(--ab-text)"
                        fontSize="10"
                        fontFamily="ui-monospace, monospace"
                      >
                        {labelText}
                      </text>
                      <g
                        transform={`translate(${pillW / 2 - 26}, 0)`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleToggleEdgePaused(edge.id);
                        }}
                        className="cursor-pointer"
                      >
                        <title>{isPaused ? tUi('board:auto.resumeWire') : tUi('board:auto.pauseWire')}</title>
                        <circle r="8" fill="var(--ab-surface-elevated)" stroke="var(--ab-border)" strokeWidth="1" />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="var(--ab-accent)"
                          fontSize="9"
                          fontFamily="ui-monospace, monospace"
                        >
                          {isPaused ? '▶' : '⏸'}
                        </text>
                      </g>
                      <g
                        transform={`translate(${pillW / 2 - 9}, 0)`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleDeleteEdge(edge.id);
                        }}
                        className="cursor-pointer"
                      >
                        <title>{tUi('board:canvas.disconnectWire')}</title>
                        <circle r="8" fill="var(--ab-surface-elevated)" stroke="var(--ab-border)" strokeWidth="1" />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="var(--ab-muted)"
                          fontSize="11"
                          fontFamily="ui-monospace, monospace"
                        >
                          ×
                        </text>
                      </g>
                    </g>
                  )}
                </g>
              );
            })}

            {wireDraft && (
              <path
                d={`M ${wireDraft.startX} ${wireDraft.startY} C ${wireDraft.startX + 70} ${wireDraft.startY}, ${wireDraft.currentX - 70} ${wireDraft.currentY}, ${wireDraft.currentX} ${wireDraft.currentY}`}
                fill="none"
                stroke="var(--ab-accent)"
                strokeWidth="2"
                strokeDasharray="6 5"
              />
            )}
          </svg>

          {/* 3. Nodes Layer */}
          {board.nodes.map((node) => {
            if (hiddenCollapsedNodeIds.has(node.id)) return null;

            if (node.kind === 'chat') {
              return (
                <div
                  key={node.id}
                  style={{ position: 'absolute', left: node.x, top: node.y, zIndex: node.zIndex }}
                >
                  <AiBoardChatNode
                    board={board}
                    node={node}
                    brands={brands}
                    customPrompts={customPrompts}
                    pinnedPromptIds={pinnedPromptIds}
                    ultraEcoMode={ultraEcoMode}
                    isWireTargetActive={Boolean(wireDraft)}
                    suppressComposer={Boolean(copilotOpen || usingEmbeddedAgentPane)}
                    onFocusCopilot={usingEmbeddedAgentPane ? onFocusEmbeddedAgent : onToggleCopilot}
                    pendingPrompt={chatNodes[0]?.id === node.id ? pendingPrompt : null}
                    onConsumePendingPrompt={onConsumePendingPrompt}
                    onStartDrag={(e) => handleStartDragNode(node, e)}
                    onStartResize={(e) => handleStartResize('node', node.id, node.width, node.height, e)}
                    onCompleteWireToChat={handleCompleteWireToChat}
                    onUpdateNode={handleUpdateNode}
                    onDeleteNode={handleDeleteNode}
                    onForkChat={handleForkChat}
                    onSpawnOutputCard={handleSpawnOutputCard}
                    onSpawnMindmap={handleSpawnMindmapFromChat}
                    onSaveToVault={(payload) => onSaveToVault(payload)}
                    onSendToScriptStudio={onSendToScriptStudio}
                    onSendToCarouselStudio={onSendToCarouselStudio}
                    onOpenRepurposeWithText={onOpenRepurposeWithText}
                    onDropVideoOnBoard={
                      onDropVideoOnBoard ? (video) => onDropVideoOnBoard(video, false) : undefined
                    }
                    onGeneratingStateChange={(cid, gen) =>
                      setGeneratingChatIds((prev) => ({ ...prev, [cid]: gen }))
                    }
                    isFullscreen={fullscreenNodeId === node.id}
                    onToggleFullscreen={(cid) =>
                      setFullscreenNodeId((cur) => (cur === cid ? null : cid))
                    }
                    onOpenApiModal={onOpenApiModal}
                    customSkills={customSkills}
                    activeSkillId={activeSkillId}
                    onSelectSkill={onSelectSkill}
                    onOpenSkillTrainer={onOpenSkillTrainer}
                    onWireAllToChat={handleWireAllToChat}
                    onTogglePauseEdge={handleToggleEdgePaused}
                    onOpenTeleprompter={onOpenTeleprompter}
                    onCreateReadyPostFromChat={handleCreateReadyPostFromChat}
                    workspaceMentionCatalog={workspaceMentionCatalog}
                    cameraGear={cameraGear}
                    activeProfileId={activeProfileId}
                    activeProfileName={activeProfileName}
                    activePersonalization={activePersonalization}
                    creatorMemory={creatorMemory}
                    onApplyBrainPreferencesUpdate={onApplyBrainPreferencesUpdate}
                  />
                </div>
              );
            }

            // FRAMELESS CANVAS ANNOTATION
            if (node.kind === 'annotation') {
              const isSelected = selectedNodeId === node.id || selectedNodeIds.includes(node.id);
              const isEditingAnn = editingAnnotationId === node.id;
              const styleCfg: AnnotationStyle = node.annotationStyle || {
                fontSize: 28,
                bold: true,
                italic: false,
                align: 'left',
                textColor: '#F8FAFC',
              };
              return (
                <div
                  key={node.id}
                  data-testid={`ai-board-node-${node.id}`}
                  style={{
                    position: 'absolute',
                    left: node.x,
                    top: node.y,
                    width: node.width,
                    minHeight: node.height,
                    zIndex: node.zIndex,
                  }}
                  onPointerDown={(e) => {
                    if (isEditingAnn) {
                      e.stopPropagation();
                      return;
                    }
                    handleStartDragNode(node, e);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setEditingAnnotationId(node.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({ nodeId: node.id, clientX: e.clientX, clientY: e.clientY });
                  }}
                  className={`ab-card group/ann relative rounded-xl p-2 transition-all cursor-grab active:cursor-grabbing ${
                    isSelected ? 'ring-1 ring-dashed ring-[var(--ab-accent)] bg-black/15' : 'hover:ring-1 hover:ring-white/15'
                  }`}
                >
                  {!isEditingAnn && (
                    <GripVertical
                      className={`w-3.5 h-3.5 text-[var(--ab-muted)] absolute left-1 top-1/2 -translate-y-1/2 pointer-events-none transition-opacity ${
                        isSelected ? 'opacity-80' : 'opacity-0 group-hover/ann:opacity-70'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  {isSelected && (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      className="ab-toolbar absolute -top-10 left-0 flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--ab-border)] shadow-xl text-xs"
                      style={{ backgroundColor: 'var(--ab-surface)' }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateNode(node.id, {
                            annotationStyle: { ...styleCfg, fontSize: Math.max(14, styleCfg.fontSize - 4) },
                          })
                        }
                        className="px-1.5 py-0.5 rounded hover:bg-[var(--ab-accent-soft)] cursor-pointer"
                      >
                        A-
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateNode(node.id, {
                            annotationStyle: { ...styleCfg, fontSize: Math.min(72, styleCfg.fontSize + 4) },
                          })
                        }
                        className="px-1.5 py-0.5 rounded hover:bg-[var(--ab-accent-soft)] cursor-pointer"
                      >
                        A+
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateNode(node.id, {
                            annotationStyle: { ...styleCfg, bold: !styleCfg.bold },
                          })
                        }
                        className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                          styleCfg.bold ? 'text-[var(--ab-accent)]' : 'text-[var(--ab-muted)]'
                        }`}
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateNode(node.id, {
                            annotationStyle: { ...styleCfg, italic: !styleCfg.italic },
                          })
                        }
                        className={`px-1.5 py-0.5 rounded italic cursor-pointer ${
                          styleCfg.italic ? 'text-[var(--ab-accent)]' : 'text-[var(--ab-muted)]'
                        }`}
                      >
                        I
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateNode(node.id, {
                            annotationStyle: {
                              ...styleCfg,
                              align:
                                styleCfg.align === 'left'
                                  ? 'center'
                                  : styleCfg.align === 'center'
                                    ? 'right'
                                    : 'left',
                            },
                          })
                        }
                        className="p-1 rounded text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                      >
                        {styleCfg.align === 'center' ? (
                          <AlignCenter className="w-3 h-3" />
                        ) : styleCfg.align === 'right' ? (
                          <AlignRight className="w-3 h-3" />
                        ) : (
                          <AlignLeft className="w-3 h-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        title={tUi('board:canvas.toggleBackgroundHighlight')}
                        onClick={() =>
                          handleUpdateNode(node.id, {
                            annotationStyle: {
                              ...styleCfg,
                              bgColor: styleCfg.bgColor ? undefined : 'rgba(56, 189, 248, 0.22)',
                            },
                          })
                        }
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] cursor-pointer ${
                          styleCfg.bgColor ? 'bg-sky-500/30 text-sky-300' : 'text-[var(--ab-muted)]'
                        }`}
                      >{tUi('board:canvas.bg')}{' '}</button>
                      {['#F8FAFC', '#38bdf8', '#2BB3C0', '#10B981', '#EC4899'].map((col) => (
                        <button
                          key={col}
                          type="button"
                          aria-label={tUi('board:auto.setAnnotationColor', { v1: col })}
                          onClick={() =>
                            handleUpdateNode(node.id, {
                              annotationStyle: { ...styleCfg, textColor: col },
                            })
                          }
                          className={`w-3 h-3 rounded-full cursor-pointer ${
                            styleCfg.textColor === col ? 'ring-1 ring-white scale-110' : ''
                          }`}
                          style={{ backgroundColor: col }}
                        />
                      ))}
                      <button
                        type="button"
                        onClick={() => handleDeleteNode(node.id)}
                        className="p-1 rounded text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {isEditingAnn ? (
                    <BoardAutoTextarea
                      ariaLabel={tUi('board:ariaLabels.annotationText')}
                      autoFocus
                      value={node.content}
                      minTextHeight={44}
                      currentCardHeight={node.height || 64}
                      chromeHeight={20}
                      minCardHeight={64}
                      onBlur={() => setEditingAnnotationId(null)}
                      onChangeText={(nextText) =>
                        handleUpdateNode(node.id, { content: nextText, title: nextText.slice(0, 32) })
                      }
                      onExpandCardHeight={(nextH) => handleUpdateNode(node.id, { height: nextH })}
                      style={{
                        fontSize: styleCfg.fontSize,
                        fontWeight: styleCfg.bold ? 800 : 400,
                        fontStyle: styleCfg.italic ? 'italic' : 'normal',
                        textAlign: styleCfg.align,
                        color: styleCfg.textColor || 'var(--ab-text)',
                        backgroundColor: styleCfg.bgColor || 'transparent',
                      }}
                      className="bg-transparent focus:outline-none leading-tight rounded-lg px-1"
                    />
                  ) : (
                    <div
                      style={{
                        fontSize: styleCfg.fontSize,
                        fontWeight: styleCfg.bold ? 800 : 400,
                        fontStyle: styleCfg.italic ? 'italic' : 'normal',
                        textAlign: styleCfg.align,
                        color: styleCfg.textColor || 'var(--ab-text)',
                        backgroundColor: styleCfg.bgColor || 'transparent',
                      }}
                      className="leading-tight whitespace-pre-wrap rounded-lg px-1"
                    >
                      {node.content || tUi('board:auto.doubleClickToTypeAnnotation')}
                    </div>
                  )}
                </div>
              );
            }

            const wired = isSourceWiredToPrimary(node.id, 'node');
            const isSelected = selectedNodeId === node.id || selectedNodeIds.includes(node.id);
            const isRecording = recordingNodeId === node.id;
            const isTranscribing = transcribingNodeId === node.id;
            const isMindmapping = mindmapLoadingId === node.id;

            const isNodeCollapsed = Boolean(node.collapsed);
            const isCardHovered = hoveredSourceKey === `node:${node.id}`;
            const showNodeActions =
              isSelected ||
              isCardHovered ||
              focusedNodeId === node.id ||
              dictatingNodeId === node.id ||
              isRecording ||
              isMindmapping;

            return (
              <div
                key={node.id}
                ref={registerCardRef(node.id)}
                data-node-id={node.id}
                data-testid={`ai-board-node-${node.id}`}
                data-node-actions-visible={showNodeActions ? 'true' : 'false'}
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') {
                    setHoveredSourceKey(`node:${node.id}`);
                  }
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType !== 'touch') {
                    setHoveredSourceKey((cur) => (cur === `node:${node.id}` ? null : cur));
                  }
                }}
                onFocus={() => setFocusedNodeId(node.id)}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setFocusedNodeId((cur) => (cur === node.id ? null : cur));
                  }
                }}
                style={{
                  position: 'absolute',
                  left: node.x,
                  top: node.y,
                  width: node.width,
                  height: isNodeCollapsed ? 44 : 'auto',
                  minHeight: isNodeCollapsed
                    ? 44
                    : manuallyResizedNodeIdsRef.current.has(node.id)
                      ? node.height
                      : 128,
                  zIndex: showNodeActions ? Math.max(node.zIndex, 45) : node.zIndex,
                  backgroundColor: 'var(--ab-surface)',
                  color: 'var(--ab-text)',
                  borderColor: isSelected
                    ? 'var(--ab-accent)'
                    : isCardHovered
                      ? 'rgba(56, 189, 248,0.38)'
                      : 'var(--ab-card-border)',
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setSelectedGroupId(null);
                  setSelectedNodeId(node.id);
                  if (!selectedNodeIds.includes(node.id)) setSelectedNodeIds([node.id]);
                  emitNodeContext(node);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedGroupId(null);
                  setSelectedNodeId(node.id);
                  setContextMenu({ nodeId: node.id, clientX: e.clientX, clientY: e.clientY });
                }}
                className={`ab-card group/card rounded-xl border shadow-lg flex flex-col transition-colors duration-150 ${
                  isSelected ? 'ring-1 ring-[var(--ab-accent)]/55' : ''
                }`}
              >
                {/* Header */}
                <div
                  data-testid={`ai-board-node-drag-${node.id}`}
                  onPointerDown={(e) => handleStartDragNode(node, e)}
                  className={`flex items-center justify-between gap-2 px-3 pt-2.5 pb-2 ${
                    isNodeCollapsed ? 'rounded-xl' : 'border-b border-[var(--ab-border)] rounded-t-xl'
                  } cursor-grab active:cursor-grabbing shrink-0 select-none`}
                  style={{ backgroundColor: 'var(--ab-surface-elevated)' }}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <GripVertical
                      className="w-3.5 h-3.5 text-[var(--ab-muted)] opacity-55 group-hover/card:opacity-100 shrink-0 pointer-events-none"
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      data-testid={`ai-board-node-collapse-${node.id}`}
                      title={isNodeCollapsed ? tUi('board:auto.expandCard') : tUi('board:auto.collapseCard')}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => handleUpdateNode(node.id, { collapsed: !node.collapsed })}
                      className="p-0.5 rounded text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer shrink-0"
                    >
                      {isNodeCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        wired ? 'bg-[#38bdf8]' : 'bg-white/25'
                      }`}
                    />
                    <AutoResizeTextarea
                      aria-label={tUi('board:canvas.cardTitle')}
                      minHeight={22}
                      maxHeight={84}
                      rows={1}
                      value={node.title}
                      onPointerDown={(e) => {
                        setSelectedGroupId(null);
                        setSelectedNodeId(node.id);
                        if (!selectedNodeIds.includes(node.id)) setSelectedNodeIds([node.id]);
                        if (mode === 'pan' || spacePressed) return;
                        const targetEl = e.currentTarget;
                        if (document.activeElement === targetEl) {
                          e.stopPropagation();
                          return;
                        }
                        e.stopPropagation();
                        const startX = e.clientX;
                        const startY = e.clientY;
                        const pointerId = e.pointerId;
                        let startedDrag = false;
                        const cleanup = () => {
                          window.removeEventListener('pointermove', onMove);
                          window.removeEventListener('pointerup', cleanup);
                          window.removeEventListener('pointercancel', cleanup);
                        };
                        const onMove = (moveEvt: PointerEvent) => {
                          if (moveEvt.pointerId !== pointerId || startedDrag) return;
                          if (
                            hasExceededDragThreshold(
                              startX,
                              startY,
                              moveEvt.clientX,
                              moveEvt.clientY,
                              4
                            )
                          ) {
                            startedDrag = true;
                            cleanup();
                            targetEl.blur();
                            startNodeDragFromClientPoint(node, startX, startY);
                          }
                        };
                        window.addEventListener('pointermove', onMove);
                        window.addEventListener('pointerup', cleanup);
                        window.addEventListener('pointercancel', cleanup);
                      }}
                      onChange={(e) => handleUpdateNode(node.id, { title: e.target.value })}
                      className="bg-transparent text-xs font-semibold leading-snug text-[var(--ab-text)] focus:outline-none w-full cursor-text"
                    />
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!showNodeActions ? (
                      <span className="text-[10px] font-mono uppercase text-[var(--ab-muted)] px-1">
                        {node.platform || node.kind}
                      </span>
                    ) : (
                      <div
                        data-testid={`ai-board-node-header-actions-${node.id}`}
                        className="hidden md:flex items-center gap-0.5"
                      >
                        <span onPointerDown={(e) => e.stopPropagation()}>
                          <LinkToAgentButton
                            variant="icon"
                            testId={`board-node-link-agent-${node.id}`}
                            className="!w-6 !h-6"
                            asset={{
                              id: node.id,
                              type: 'board_item',
                              title: node.title || 'Board Note',
                              subtitle: `${node.platform || node.kind} · AI Agent Board`,
                              payload: {
                                content: node.content,
                                highlights: node.highlights,
                                sourceUrl: node.sourceUrl,
                                kind: node.kind,
                              },
                            }}
                          />
                        </span>
                        <button
                          type="button"
                          title={tUi('board:canvas.focusModeF')}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => setFullscreenNodeId(node.id)}
                          className="p-1 rounded text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                        >
                          <Maximize2 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title={tUi('board:canvas.duplicateCard')}
                          aria-label={tUi('board:auto.duplicateCard', { v1: node.title })}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => handleDuplicateNode(node.id)}
                          className="p-1 rounded text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={tUi('board:auto.deleteCard', { v1: node.title })}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => handleDeleteNode(node.id)}
                          className="p-1 rounded text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Selected Quick Card Tools */}
                {isSelected && !isNodeCollapsed && (
                  <div
                    className="px-2.5 py-1 border-b border-[var(--ab-border)] flex flex-wrap items-center justify-end gap-1"
                    style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-1 text-[10px]">
                      {node.content && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(node.content);
                            onNotify?.(`Copied "${node.title}" transcript/text`);
                          }}
                          className="px-1.5 py-0.5 rounded border border-[var(--ab-border)] hover:border-[var(--ab-accent)] text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                        >{tUi('board:canvas.copyText')}{' '}</button>
                      )}
                      {onOpenTeleprompter && node.content && (
                        <button
                          type="button"
                          data-testid={`card-teleprompter-btn-${node.id}`}
                          onClick={() => onOpenTeleprompter(node.title, node.content)}
                          className="px-1.5 py-0.5 rounded border border-[#38bdf8]/40 bg-[#38bdf8]/10 text-[#38bdf8] font-semibold cursor-pointer inline-flex items-center gap-0.5"
                        >
                          <Mic className="w-2.5 h-2.5" />{' '}{tUi('board:canvas.record')}{' '}</button>
                      )}
                      {node.kind === 'link' && onToggleRightPanel && (
                        <button
                          type="button"
                          onClick={() => onToggleRightPanel('discover')}
                          className="px-1.5 py-0.5 rounded border border-white/[0.12] text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                        >{tUi('board:canvas.discover')}{' '}</button>
                      )}
                    </div>
                  </div>
                )}

                {/* Card Body by Node Kind */}
                {!isNodeCollapsed && (
                <div data-wheel-isolated="true" className="p-3 flex flex-col gap-2 text-xs" onWheel={(e) => e.stopPropagation()}>
                  {node.kind === 'image-editor' && node.imageEditorConfig && (
                    <div className="space-y-2" onPointerDown={(e) => e.stopPropagation()}>
                      <div className="flex flex-wrap items-center gap-1">
                        {(['1:1', '16:9', '4:3', '9:16', '4:5'] as const).map((ar) => (
                          <button
                            key={ar}
                            type="button"
                            onClick={() =>
                              handleUpdateNode(node.id, {
                                imageEditorConfig: { ...node.imageEditorConfig!, aspectRatio: ar },
                              })
                            }
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono cursor-pointer ${
                              node.imageEditorConfig!.aspectRatio === ar
                                ? 'border-[var(--ab-accent)] text-[var(--ab-accent)] bg-[var(--ab-accent-soft)]'
                                : 'border-[var(--ab-border)] text-[var(--ab-muted)]'
                            }`}
                          >
                            {ar}
                          </button>
                        ))}
                        <div className="w-24 shrink-0">
                          <ObsidianSelect
                            size="sm"
                            ariaLabel={tUi('board:ariaLabels.imageQuality')}
                            value={node.imageEditorConfig.quality || 'high'}
                            onChange={(val) =>
                              handleUpdateNode(node.id, {
                                imageEditorConfig: {
                                  ...node.imageEditorConfig!,
                                  quality: val as 'low' | 'medium' | 'high',
                                },
                              })
                            }
                            options={[
                              { value: 'low', label: 'Fast' },
                              { value: 'medium', label: 'Medium' },
                              { value: 'high', label: 'High HD' },
                            ]}
                          />
                        </div>
                        <div className="ml-auto w-24 shrink-0">
                          <ObsidianSelect
                            size="sm"
                            ariaLabel={tUi('board:ariaLabels.batchCount')}
                            value={String(node.imageEditorConfig.batchCount)}
                            onChange={(val) =>
                              handleUpdateNode(node.id, {
                                imageEditorConfig: {
                                  ...node.imageEditorConfig!,
                                  batchCount: Number(val),
                                },
                              })
                            }
                            options={[1, 2, 3, 4].map((cnt) => ({
                              value: String(cnt),
                              label: `${cnt}x Batch`,
                            }))}
                          />
                        </div>
                      </div>

                      <BoardAutoTextarea
                        ariaLabel={tUi('board:ariaLabels.imagePrompt')}
                        value={node.imageEditorConfig.prompt}
                        minTextHeight={56}
                        currentCardHeight={node.height}
                        chromeHeight={
                          232 +
                          (isSelected ? 32 : 0) +
                          ((node.imageEditorConfig.variants?.length || 0) > 0 ? 115 : 0)
                        }
                        minCardHeight={220}
                        onChangeText={(nextText) =>
                          handleUpdateNode(node.id, {
                            imageEditorConfig: { ...node.imageEditorConfig!, prompt: nextText },
                            content: nextText,
                          })
                        }
                        onExpandCardHeight={(nextH) => handleUpdateNode(node.id, { height: nextH })}
                        placeholder={tUi('board:canvas.describeThumbnailAdStaticOrCover')}
                        className="rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] p-2 text-xs focus:outline-none focus:border-[var(--ab-accent)]"
                      />

                      <div className="flex items-center justify-between gap-1.5">
                        <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--ab-border)] text-[10px] text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer">
                          <ImageIcon className="w-3 h-3" />
                          <span>{tUi('board:canvas.refImage')}{node.imageEditorConfig.referenceImages?.length || 0})
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onloadend = () => {
                                const url = typeof reader.result === 'string' ? reader.result : '';
                                if (!url) return;
                                handleUpdateNode(node.id, {
                                  imageEditorConfig: {
                                    ...node.imageEditorConfig!,
                                    referenceImages: [
                                      ...(node.imageEditorConfig!.referenceImages || []),
                                      url,
                                    ].slice(-4),
                                  },
                                });
                              };
                              reader.readAsDataURL(file);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        {Array.isArray(node.imageEditorConfig.history) &&
                          node.imageEditorConfig.history.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const latest = node.imageEditorConfig!.history![0];
                                if (!latest) return;
                                handleUpdateNode(node.id, {
                                  imageEditorConfig: {
                                    ...node.imageEditorConfig!,
                                    prompt: latest.prompt,
                                    variants: latest.variants,
                                  },
                                });
                                onNotify?.('Restored previous image batch');
                              }}
                              className="px-2 py-1 rounded-md border border-[var(--ab-border)] text-[10px] text-sky-300 cursor-pointer"
                            >{tUi('board:canvas.history')}{node.imageEditorConfig.history.length})
                            </button>
                          )}
                      </div>

                      <button
                        type="button"
                        disabled={imageBatchLoadingId === node.id}
                        onClick={() => void handleRunImageEditorBatch(node)}
                        className="w-full py-1.5 rounded-lg text-white text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--ab-accent)' }}
                      >
                        {imageBatchLoadingId === node.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {imageBatchLoadingId === node.id ? tUi('board:auto.generatingConcepts') : tUi('board:auto.generateImageBatch')}
                      </button>

                      {Array.isArray(node.imageEditorConfig.variants) && node.imageEditorConfig.variants.length > 0 && (
                        <div className="grid grid-cols-2 gap-1.5 pt-1">
                          {node.imageEditorConfig.variants.map((v) => (
                            <div key={v.id} className="rounded-lg border border-[var(--ab-border)] overflow-hidden bg-black/20">
                              <img src={v.imageDataUrl} alt={v.title} className="w-full h-20 object-cover" />
                              <div className="p-1 flex items-center justify-between gap-1 text-[10px]">
                                <span className="truncate">{v.title}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSpawnOutputCard({
                                      title: v.title,
                                      content: v.summary,
                                      imageDataUrl: v.imageDataUrl,
                                      nearNode: node,
                                    })
                                  }
                                  className="text-[var(--ab-accent)] font-bold shrink-0 cursor-pointer"
                                >{tUi('board:canvas.card')}{' '}</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {node.kind === 'creator-profile' && node.creatorProfileData && (
                    <div className="space-y-2" onPointerDown={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--ab-muted)]">
                        <span>{node.creatorProfileData.handle}</span>
                        <span>
                          {/follower/i.test(node.creatorProfileData.followersLabel)
                            ? node.creatorProfileData.followersLabel
                            : `${node.creatorProfileData.followersLabel} followers`}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="w-36 shrink-0">
                          <ObsidianSelect
                            size="sm"
                            ariaLabel={tUi('board:ariaLabels.creatorFeedMode')}
                            value={node.creatorProfileData.mode}
                            onChange={(val) =>
                              handleUpdateNode(node.id, {
                                creatorProfileData: {
                                  ...node.creatorProfileData!,
                                  mode: val as typeof node.creatorProfileData.mode,
                                },
                              })
                            }
                            options={[
                              { value: 'latest-outliers', label: 'Latest & Outliers' },
                              { value: 'outliers-only', label: 'Outliers Only' },
                              { value: 'latest-only', label: 'Latest Only' },
                            ]}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateNode(node.id, {
                              creatorProfileData: {
                                ...node.creatorProfileData!,
                                lastSyncedAt: new Date().toISOString(),
                              },
                            });
                            onNotify?.(`Synced latest posts for ${node.creatorProfileData?.handle}`);
                          }}
                          className="px-2 py-0.5 rounded border border-[var(--ab-border)] text-[10px] hover:border-cyan-400 text-cyan-300 cursor-pointer inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-2.5 h-2.5" />{' '}{tUi('board:canvas.sync')}{' '}</button>
                        <label className="inline-flex items-center gap-1 text-[10px] text-emerald-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={node.creatorProfileData.autoRefreshDaily}
                            onChange={(e) =>
                              handleUpdateNode(node.id, {
                                creatorProfileData: {
                                  ...node.creatorProfileData!,
                                  autoRefreshDaily: e.target.checked,
                                },
                              })
                            }
                          />{tUi('board:canvas.autoSync')}{' '}</label>
                      </div>
                      <div className="space-y-1.5">
                        {node.creatorProfileData.posts
                          .filter((p) =>
                            node.creatorProfileData!.mode === 'outliers-only' ? p.isOutlier : true
                          )
                          .map((p) => {
                            const viewsDisplay = /view/i.test(p.viewsLabel) ? p.viewsLabel : `${p.viewsLabel} views`;
                            return (
                              <div
                                key={p.id}
                                className="rounded-lg border border-[var(--ab-border)] p-2 flex items-start justify-between gap-1.5"
                                style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-[11px] font-semibold truncate">{p.title}</div>
                                  <div className="text-[10px] font-mono text-sky-400">
                                    {viewsDisplay} · {p.outlierMultiplier}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    title={tUi('board:canvas.savePostToSwipeVault')}
                                    onClick={() =>
                                      onSaveToVault({
                                        title: `${node.creatorProfileData!.handle}: ${p.title}`,
                                        content: `Outlier post from ${node.creatorProfileData!.handle} (${viewsDisplay} · ${p.outlierMultiplier})`,
                                        kind: 'video',
                                        sourceUrl: p.sourceUrl,
                                        platform: node.creatorProfileData!.platform,
                                      })
                                    }
                                    className="px-1.5 py-0.5 rounded border border-[var(--ab-border)] hover:border-sky-400 text-[10px] cursor-pointer"
                                  >{tUi('board:canvas.vault')}{' '}</button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      addNode(
                                        {
                                          kind: 'link',
                                          title: p.title,
                                          width: 330,
                                          height: 190,
                                          accentColor: '#38bdf8',
                                          platform: node.creatorProfileData!.platform,
                                          sourceUrl: p.sourceUrl,
                                          content: `Outlier post from ${node.creatorProfileData!.handle} (${viewsDisplay} · ${p.outlierMultiplier})`,
                                        },
                                        { x: node.x + node.width + 44, y: node.y }
                                      )
                                    }
                                    className="px-1.5 py-0.5 rounded bg-[var(--ab-accent-soft)] text-[var(--ab-accent)] text-[10px] font-bold cursor-pointer"
                                  >{tUi('board:canvas.drop')}{' '}</button>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {node.kind === 'content-project' && node.contentProjectData && (() => {
                    const projectData = node.contentProjectData!;
                    const structured = projectData.readyProject;
                    const isEditingPost = Boolean(editingReadyPostIds[node.id]);
                    const itemCount =
                      structured?.items?.length ||
                      (projectData.postText || node.content || '')
                        .split('\n')
                        .filter((l) => l.trim().length > 0).length;
                    const formatSummaryPill = formatReadyPostPillSummary({
                      productionFormat: structured?.productionFormat || projectData.productionFormat,
                      itemCount,
                      totalDurationSec: structured?.totalDurationSec,
                    });
                    const copyableText = structured
                      ? buildReadyProjectDisplayText(structured)
                      : stripChatMarkdown(projectData.postText || node.content || '');

                    return (
                      <div
                        data-testid={`ready-post-card-${node.id}`}
                        className="space-y-2.5 text-[#E4E4E7]"
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        {/* Monochrome Header Pill + Copy / Edit Controls */}
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/[0.08]">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#121417] border border-white/[0.08] text-[10px] font-mono text-[#38bdf8] truncate">
                            {formatSummaryPill}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(copyableText);
                                setCopiedReadyPostId(node.id);
                                window.setTimeout(
                                  () => setCopiedReadyPostId((cur) => (cur === node.id ? null : cur)),
                                  1500
                                );
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-white/[0.08] bg-[#121417] hover:border-white/[0.2] text-[10px] font-medium text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                            >
                              {copiedReadyPostId === node.id ? (
                                <Check className="w-2.5 h-2.5 text-[#38bdf8]" />
                              ) : (
                                <Copy className="w-2.5 h-2.5" />
                              )}
                              {copiedReadyPostId === node.id ? tUi('board:auto.copied') : tUi('board:agentModals.copy')}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingReadyPostIds((prev) => ({
                                  ...prev,
                                  [node.id]: !prev[node.id],
                                }))
                              }
                              className="px-2 py-0.5 rounded border border-white/[0.08] bg-[#121417] hover:border-white/[0.2] text-[10px] font-medium text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                            >
                              {isEditingPost ? tUi('board:auto.done') : tUi('board:chatNode.edit')}
                            </button>
                          </div>
                        </div>

                        {/* Monochrome Platform Selector */}
                        <div className="flex flex-wrap items-center gap-1">
                          {CHANNELS.map((ch) => {
                            const active = projectData.targetChannels.includes(ch);
                            const channelMeta: Record<string, { short: string; full: string }> = {
                              instagram: { short: 'IG', full: 'Instagram' },
                              tiktok: { short: 'TT', full: 'TikTok' },
                              youtube: { short: 'YT', full: 'YouTube' },
                              linkedin: { short: 'LI', full: 'LinkedIn' },
                              facebook: { short: 'FB', full: 'Facebook' },
                              x: { short: 'X', full: 'X (Twitter)' },
                            };
                            const meta = channelMeta[ch] || { short: ch.slice(0, 2).toUpperCase(), full: ch };
                            return (
                              <button
                                key={ch}
                                type="button"
                                title={tUi('board:auto.targetPublishPlatform', { v1: meta.full, v2: active ? 'selected' : 'click to include' })}
                                aria-label={tUi('board:auto.toggleTargetPlatform', { v1: meta.full })}
                                aria-pressed={active}
                                onClick={() => {
                                  const cur = projectData.targetChannels;
                                  const next = cur.includes(ch) ? cur.filter((x) => x !== ch) : [...cur, ch];
                                  handleUpdateNode(node.id, {
                                    contentProjectData: {
                                      ...projectData,
                                      targetChannels: next.length ? next : ['instagram'],
                                    },
                                  });
                                }}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase border cursor-pointer transition-colors ${
                                  active
                                    ? 'border-[#38bdf8]/60 bg-[#38bdf8]/15 text-[#38bdf8]'
                                    : 'border-white/[0.08] bg-[#121417] text-[#71717A] hover:text-[#E4E4E7]'
                                }`}
                              >
                                {meta.short}
                              </button>
                            );
                          })}
                        </div>

                        {isEditingPost ? (
                          <BoardAutoTextarea
                            ariaLabel={tUi('board:ariaLabels.contentProjectDraft')}
                            value={projectData.postText || node.content}
                            minTextHeight={96}
                            currentCardHeight={node.height}
                            chromeHeight={184 + (isSelected ? 32 : 0)}
                            minCardHeight={240}
                            onChangeText={(nextText) =>
                              handleUpdateNode(node.id, {
                                content: nextText,
                                contentProjectData: { ...projectData, postText: nextText },
                              })
                            }
                            onExpandCardHeight={(nextH) => handleUpdateNode(node.id, { height: nextH })}
                            className="rounded-lg border border-white/[0.1] bg-[#0B0C0E] p-2.5 text-xs text-[#F4F4F5] leading-relaxed focus:outline-none focus:border-[#38bdf8]/50"
                          />
                        ) : structured && structured.items.length > 0 ? (
                          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                            {structured.audioDirection && (
                              <div className="rounded-lg border border-white/[0.08] bg-[#121417] px-2.5 py-1.5 text-[11px] text-[#A1A1AA]">
                                <span className="font-mono uppercase text-[9px] tracking-wider text-[#38bdf8] mr-1.5">{tUi('board:canvas.audio')}{' '}</span>
                                {structured.audioDirection}
                              </div>
                            )}
                            {structured.items.map((item) => (
                              <div
                                key={item.id}
                                className="rounded-lg border border-white/[0.08] bg-[#121417] px-2.5 py-2 space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                                  <span className="font-semibold text-[#F4F4F5] truncate">
                                    {item.label}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-[#0B0C0E] border border-white/[0.08] text-[#38bdf8] shrink-0">
                                    {item.timecode}
                                  </span>
                                </div>
                                {(item.cameraFraming || item.visual) && (
                                  <div className="text-[11px] text-[#E4E4E7] leading-snug">
                                    {item.cameraFraming || item.visual}
                                  </div>
                                )}
                                {item.actionLighting && (
                                  <div className="text-[11px] text-[#A1A1AA] leading-snug">
                                    {item.actionLighting}
                                  </div>
                                )}
                                {item.spokenOrVoiceover && (
                                  <div className="text-[11px] text-[#F4F4F5] italic leading-snug border-l-2 border-[#38bdf8]/60 pl-2">
                                    {item.spokenOrVoiceover}
                                  </div>
                                )}
                                {item.onScreenText && (
                                  <div className="text-[10px] font-mono uppercase text-[#38bdf8]">{tUi('board:canvas.text')}{' '}{item.onScreenText}
                                  </div>
                                )}
                                {item.audioCue && (
                                  <div className="text-[10px] text-[#A1A1AA]">{tUi('board:canvas.cue')}{' '}{item.audioCue}
                                  </div>
                                )}
                                {item.notes && (
                                  <div className="text-[11px] text-[#A1A1AA] leading-snug">
                                    {item.notes}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="rounded-lg border border-white/[0.08] bg-[#121417] p-2.5 max-h-48 overflow-y-auto text-xs text-[#D4D4D8] leading-relaxed whitespace-pre-wrap">
                            {stripChatMarkdown(projectData.postText || node.content || '')}
                          </div>
                        )}

                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            data-testid={`ready-post-open-studio-${node.id}`}
                            onClick={() => {
                              if (structured) {
                                void onSendToScriptStudio(
                                  structured.title || node.title,
                                  buildReadyProjectDisplayText(structured),
                                  {
                                    readyProject: structured,
                                    productionFormat: structured.productionFormat,
                                    sourceChatNodeId: projectData.sourceChatNodeId,
                                    cameraGear,
                                  }
                                );
                              } else {
                                onOpenRepurposeWithText(
                                  node.title,
                                  projectData.postText || node.content
                                );
                              }
                            }}
                            className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#F4F4F5] hover:bg-white text-[#0B0C0E] text-[11px] font-semibold cursor-pointer transition-colors truncate"
                          >{tUi('board:canvas.openInProductionStudio')}{' '}</button>
                          {structured && onStartFilmingFromReadyPost && (
                            <button
                              type="button"
                              data-testid={`ready-post-filming-mode-${node.id}`}
                              onClick={() => onStartFilmingFromReadyPost(structured)}
                              className="px-2.5 py-1.5 rounded-lg border border-white/[0.12] bg-[#121417] hover:border-[#38bdf8]/50 text-[#E4E4E7] text-[11px] font-medium cursor-pointer inline-flex items-center gap-1 shrink-0"
                            >
                              <Film className="w-3 h-3 text-[#38bdf8]" />{tUi('board:canvas.filming')}{' '}</button>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {node.kind === 'website' && (
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-emerald-400" onPointerDown={(e) => e.stopPropagation()}>
                      <span className="truncate inline-flex items-center gap-1">
                        <Globe className="w-3 h-3 shrink-0" />
                        {node.scrapedDomain || node.sourceUrl} · {node.scrapedAtLabel || tUi('board:auto.scraped')}
                      </span>
                      {node.sourceUrl && (
                        <button
                          type="button"
                          disabled={scrapingNodeId === node.id}
                          onClick={() => void spawnScrapedWebsiteNode(node.sourceUrl!, node.id)}
                          className="inline-flex items-center gap-1 text-[var(--ab-accent)] hover:underline cursor-pointer shrink-0"
                        >
                          <RefreshCw className={`w-3 h-3 ${scrapingNodeId === node.id ? 'animate-spin' : ''}`} />{tUi('board:canvas.refresh')}{' '}</button>
                      )}
                    </div>
                  )}

                  {node.kind === 'visual-blueprint' && node.visualBlueprintData && (
                    <div
                      data-testid={`board-blueprint-card-${node.id}`}
                      className="space-y-2"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                        <div className="rounded border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] px-2 py-1">
                          <div className="opacity-65">{tUi('board:canvas.cuts')}</div>
                          <div className="font-bold text-[#F1F5F6]">
                            {node.visualBlueprintData.blueprintSummary.totalCuts}
                          </div>
                        </div>
                        <div className="rounded border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] px-2 py-1">
                          <div className="opacity-65">{tUi('board:canvas.avgCut')}</div>
                          <div className="font-bold text-[#2BB3C0]">
                            {node.visualBlueprintData.blueprintSummary.averageShotLengthSec}s
                          </div>
                        </div>
                        <div className="rounded border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] px-2 py-1">
                          <div className="opacity-65">{tUi('board:canvas.n3sHook')}</div>
                          <div className="font-bold text-[#38bdf8]">
                            {node.visualBlueprintData.blueprintSummary.hookCutsFirst3Sec}
                          </div>
                        </div>
                      </div>

                      {node.visualBlueprintData.scenes.length > 0 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                          {node.visualBlueprintData.scenes.slice(0, 8).map((sc) => {
                            const thumb = sc.customImageDataUrl || sc.thumbnailDataUrl || '';
                            const meta = SETUP_GROUP_META[sc.setupGroup];
                            return (
                              <div
                                key={sc.sceneNumber}
                                title={`Scene ${sc.sceneNumber}: ${formatSceneRangeBadge(
                                  sc.startSec,
                                  sc.endSec,
                                  sc.durationSec
                                )} · ${sc.shotSize}`}
                                className="w-16 shrink-0 rounded overflow-hidden border border-[var(--ab-border)] bg-black"
                              >
                                <div className="aspect-video w-full bg-[#090F13] flex items-center justify-center relative">
                                  {thumb ? (
                                    <img
                                      src={thumb}
                                      alt={tUi('board:auto.scene', { v1: sc.sceneNumber })}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <span className="text-[9px] font-mono opacity-60">
                                      S{sc.sceneNumber}
                                    </span>
                                  )}
                                  <span
                                    style={{ backgroundColor: meta?.color || '#2BB3C0' }}
                                    className="absolute bottom-0 inset-x-0 h-0.5"
                                  />
                                </div>
                                <div className="px-1 py-0.5 text-[9px] font-mono text-center truncate opacity-85">
                                  S{sc.sceneNumber} · {sc.durationSec.toFixed(1)}s
                                </div>
                              </div>
                            );
                          })}
                          {node.visualBlueprintData.scenes.length > 8 && (
                            <span className="px-1.5 text-[10px] font-mono opacity-75 shrink-0">
                              +{node.visualBlueprintData.scenes.length - 8}{' '}{tUi('board:canvas.more')}{' '}</span>
                          )}
                        </div>
                      )}

                      <div className="text-[11px] leading-snug opacity-85 line-clamp-2">
                        {node.visualBlueprintData.remixedConcept
                          ? `Concept: ${node.visualBlueprintData.remixedConcept}`
                          : node.visualBlueprintData.blueprintSummary.pacingStyle}
                      </div>

                      <button
                        type="button"
                        data-testid={`board-blueprint-ask-copilot-${node.id}`}
                        onClick={() => onAskCopilotAboutBlueprint?.(node)}
                        className="w-full py-1.5 px-2.5 rounded-lg border border-white/[0.12] bg-[#121417] hover:border-[#38bdf8]/50 text-[#F4F4F5] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" />
                        <span>{tUi('board:canvas.askYoutumaxAiAgentAboutThis')}</span>
                      </button>
                    </div>
                  )}

                  {/* Video / Image Embed & Inline Native MP4 / Compressed Video Playback */}
                  {node.kind !== 'image-editor' &&
                    node.kind !== 'creator-profile' &&
                    node.kind !== 'content-project' &&
                    node.kind !== 'visual-blueprint' &&
                    (() => {
                      const nodeEmbed = node.sourceUrl
                        ? resolveVideoEmbedInfo(node.sourceUrl, { autoplay: true })
                        : null;
                      const directVideoSrc =
                        node.videoUrl ||
                        (node.localMediaId ? localMediaUrls[node.localMediaId] : '') ||
                        '';
                      const canPlayDirectVideo = Boolean(directVideoSrc);
                      const isPlayingDirect = playingNodeId === node.id && canPlayDirectVideo;
                      const isPlayingIframe =
                        playingNodeId === node.id &&
                        !canPlayDirectVideo &&
                        Boolean(nodeEmbed?.isEmbeddable && nodeEmbed.embedUrl);
                      const previewSrc =
                        node.imageDataUrl || node.thumbnailUrl || nodeEmbed?.thumbnailUrl || '';

                      if (isPlayingDirect) {
                        return (
                          <div className="space-y-1.5" onPointerDown={(e) => e.stopPropagation()}>
                            <div className="w-full max-h-56 rounded-lg overflow-hidden border border-[var(--ab-border)] bg-black">
                              <video
                                data-testid={`board-card-inline-video-${node.id}`}
                                src={directVideoSrc}
                                poster={previewSrc || undefined}
                                controls
                                autoPlay
                                playsInline
                                loop
                                className="w-full max-h-56 object-contain bg-black"
                              />
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setPlayingNodeId(null)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--ab-border)] text-[11px] font-medium text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                              >
                                <Square className="w-2.5 h-2.5 fill-current" />{' '}{tUi('board:canvas.stopVideo')}{' '}</button>
                              {node.compressionLabel && (
                                <span className="text-[10px] font-mono text-emerald-400 truncate">
                                  {node.compressionLabel}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      }

                      if (isPlayingIframe && nodeEmbed?.embedUrl) {
                        return (
                          <div className="space-y-1.5" onPointerDown={(e) => e.stopPropagation()}>
                            <div className="w-full aspect-video rounded-lg overflow-hidden border border-[var(--ab-border)] bg-black">
                              <iframe
                                data-testid={`board-card-inline-player-${node.id}`}
                                src={nodeEmbed.embedUrl}
                                title={node.title}
                                className="w-full h-full border-0"
                                allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; fullscreen"
                                allowFullScreen
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => setPlayingNodeId(null)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--ab-border)] text-[11px] font-medium text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                            >
                              <Square className="w-2.5 h-2.5 fill-current" />{' '}{tUi('board:canvas.stopVideo')}{' '}</button>
                          </div>
                        );
                      }
                      if (!previewSrc && !canPlayDirectVideo) return null;
                      return (
                        <div className="relative rounded-lg overflow-hidden border border-[var(--ab-border)] bg-black">
                          {previewSrc ? (
                            <img
                              src={previewSrc}
                              alt={node.title}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                              className="w-full h-36 object-cover"
                            />
                          ) : (
                            <div className="w-full h-28 flex items-center justify-center text-[var(--ab-muted)] text-xs">
                              <Film className="w-5 h-5 mr-1.5 text-[var(--ab-accent)]" />{tUi('board:canvas.compressedVideoReady')}{' '}</div>
                          )}
                          {node.compressionLabel && (
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 border border-emerald-500/40 text-[9px] font-mono text-emerald-300">
                              {node.compressionLabel}
                            </span>
                          )}
                          {node.analysisStatus === 'analyzing' && (
                            <span
                              data-testid={`board-card-analyzing-badge-${node.id}`}
                              className="absolute top-1.5 left-1.5 inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/85 border border-[#38bdf8]/50 text-[10px] font-semibold text-[#F3F5F7] backdrop-blur-sm"
                            >
                              <CircularProgressRing
                                progress={64}
                                size={14}
                                strokeWidth={2}
                                className="animate-spin [animation-duration:2.6s]"
                              />
                              <span>{tUi('board:canvas.analyzingFormat')}</span>
                            </span>
                          )}
                          {node.analysisStatus === 'ready' && node.referenceAnalysis?.formatLabel && (
                            <span
                              data-testid={`board-card-format-badge-${node.id}`}
                              className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/85 border border-[#38bdf8]/45 text-[10px] font-semibold text-[#38bdf8] backdrop-blur-sm max-w-[85%] truncate"
                            >
                              <Sparkles className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">{node.referenceAnalysis.formatLabel}</span>
                            </span>
                          )}
                          {node.analysisStatus === 'error' && onRetryInspirationAnalysis && (
                            <button
                              type="button"
                              data-testid={`board-card-retry-analysis-${node.id}`}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={onRetryInspirationAnalysis}
                              className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-black/85 hover:bg-[#ffffff] text-[#38bdf8] hover:text-[#0B0E11] border border-[#38bdf8]/50 text-[10px] font-semibold cursor-pointer transition-colors"
                            >
                              <RefreshCw className="w-2.5 h-2.5" />
                              <span>{tUi('board:canvas.retryAnalysis')}</span>
                            </button>
                          )}
                          {(canPlayDirectVideo || nodeEmbed?.isEmbeddable) && (
                            <button
                              type="button"
                              data-testid={`board-card-play-btn-${node.id}`}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={() => setPlayingNodeId(node.id)}
                              className="absolute bottom-2 right-2 px-2.5 py-1 rounded-md bg-black/80 hover:bg-[var(--ab-accent)] text-white border border-white/20 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Play className="w-3 h-3 fill-current" />{' '}{tUi('board:canvas.play')}{' '}</button>
                          )}
                        </div>
                      );
                    })()}

                  {node.sourceUrl && node.kind !== 'website' && (
                    <a
                      href={node.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-mono text-[var(--ab-accent)] truncate hover:underline"
                    >
                      {node.sourceUrl}
                    </a>
                  )}

                  {node.kind === 'voice' && (
                    <div
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-[var(--ab-border)]"
                      style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                    >
                      <button
                        type="button"
                        disabled={isTranscribing}
                        onClick={() => void handleToggleVoiceRecord(node)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                          isRecording ? 'bg-red-500 text-white' : 'bg-[var(--ab-accent)] text-white'
                        }`}
                      >
                        {isTranscribing ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : isRecording ? (
                          <Square className="w-3 h-3" />
                        ) : (
                          <Mic className="w-3 h-3" />
                        )}
                        {isTranscribing ? 'Transcribing...' : isRecording ? tUi('board:auto.stopS', { v1: recordingSeconds }) : tUi('board:auto.recordVoice')}
                      </button>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--ab-muted)]">
                        {node.durationSeconds ? `${node.durationSeconds}s clip` : tUi('board:contentStudio.ready')}
                      </span>
                    </div>
                  )}

                  {node.kind !== 'image-editor' &&
                    node.kind !== 'creator-profile' &&
                    node.kind !== 'content-project' &&
                    node.kind !== 'visual-blueprint' &&
                    (editingNoteNodeIds[node.id] ? (
                      <div onPointerDown={(e) => e.stopPropagation()}>
                        <AutoResizeTextarea
                          aria-label={tUi('board:canvas.cardContent')}
                          autoFocus
                          minHeight={84}
                          maxHeight={520}
                          value={node.content}
                          onChange={(e) => handleUpdateNode(node.id, { content: e.target.value })}
                          onBlur={() =>
                            setEditingNoteNodeIds((prev) => ({ ...prev, [node.id]: false }))
                          }
                          placeholder={
                            node.kind === 'voice'
                              ? tUi('board:auto.recordAVoiceBrainstormOr')
                              : tUi('board:mobileView.writeOrPasteContext')
                          }
                          className="w-full bg-black/25 rounded-lg border border-[#38bdf8]/45 p-2 text-xs leading-relaxed text-[var(--ab-text)] placeholder:text-[var(--ab-muted)] focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div onPointerDown={(e) => e.stopPropagation()}>
                        <BoardCardMarkdownBody
                          content={node.content}
                          placeholder={
                            node.kind === 'voice'
                              ? tUi('board:auto.recordAVoiceBrainstormOr')
                              : tUi('board:auto.clickToWriteOrPaste')
                          }
                          expanded={Boolean(expandedNoteNodeIds[node.id])}
                          onToggleExpand={() =>
                            setExpandedNoteNodeIds((prev) => ({
                              ...prev,
                              [node.id]: !prev[node.id],
                            }))
                          }
                          onEnterEdit={() =>
                            setEditingNoteNodeIds((prev) => ({ ...prev, [node.id]: true }))
                          }
                        />
                      </div>
                    ))}

                  {Array.isArray(node.attachments) && node.attachments.length > 0 && (
                    <div
                      className="pt-1.5 border-t border-[var(--ab-border)]/70 space-y-1.5"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {node.attachments.map((att) => {
                        const mediaSrc = (att.localMediaId ? localMediaUrls[att.localMediaId] : '') || att.previewDataUrl || '';
                        const isAnalyzing = analyzingAttachmentId === att.id;
                        return (
                          <div
                            key={att.id}
                            data-testid={`card-attachment-${att.id}`}
                            className="rounded-lg border border-[var(--ab-border)] p-1.5 space-y-1"
                            style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                          >
                            <div className="flex items-center justify-between gap-1.5 text-[10px]">
                              <div className="flex items-center gap-1 min-w-0 font-medium text-[var(--ab-text)]">
                                {att.kind === 'audio' ? (
                                  <Music className="w-3 h-3 text-sky-400 shrink-0" />
                                ) : att.kind === 'image' ? (
                                  <ImageIcon className="w-3 h-3 text-pink-400 shrink-0" />
                                ) : att.kind === 'video' ? (
                                  <Film className="w-3 h-3 text-cyan-400 shrink-0" />
                                ) : (
                                  <FileText className="w-3 h-3 text-emerald-400 shrink-0" />
                                )}
                                <span className="truncate">{att.name}</span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {(att.kind === 'audio' || att.kind === 'image' || att.mimeType.includes('pdf')) && mediaSrc && (
                                  <button
                                    type="button"
                                    disabled={isAnalyzing}
                                    onClick={() => void handleAnalyzeAttachment(node, att)}
                                    className="px-1.5 py-0.5 rounded border border-sky-500/40 text-sky-300 hover:bg-sky-500/15 text-[9px] font-semibold cursor-pointer disabled:opacity-45"
                                  >
                                    {isAnalyzing ? 'Reading...' : tUi('board:auto.aiVibe')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  aria-label={tUi('board:auto.removeAttachment', { v1: att.name })}
                                  onClick={() => handleRemoveAttachment(node, att.id)}
                                  className="p-0.5 text-[var(--ab-muted)] hover:text-rose-400 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                            {att.kind === 'audio' && mediaSrc && (
                              <audio
                                controls
                                preload="metadata"
                                src={mediaSrc}
                                className="w-full h-7"
                              />
                            )}
                            {att.kind === 'image' && mediaSrc && (
                              <img src={mediaSrc} alt={att.name} className="w-full max-h-24 object-cover rounded" />
                            )}
                            {att.kind === 'video' && mediaSrc && (
                              <video controls preload="metadata" src={mediaSrc} className="w-full max-h-28 rounded bg-black" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {(() => {
                    const uniqueHighlights = filterNonDuplicateHighlights(
                      node.content,
                      node.highlights
                    );
                    if (uniqueHighlights.length === 0) return null;
                    return (
                      <div className="pt-1.5 border-t border-[var(--ab-border)]/70 space-y-1">
                        {uniqueHighlights.slice(0, 3).map((hl, i) => (
                          <div key={i} className="text-[11px] text-[var(--ab-muted)] leading-snug">
                            • {hl}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
                )}

                {/* Floating Contextual Node Action Toolbar (desktop only; mobile uses unscaled >=44px action bar) */}
                {!isNodeCollapsed && showNodeActions && (
                <div
                  className="ab-toolbar hidden md:block absolute left-0 right-0 top-full pt-1.5 z-30"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <div
                    data-testid={`ai-board-node-footer-${node.id}`}
                    className="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--ab-card-border)] shadow-xl text-[11px] text-[var(--ab-muted)]"
                    style={{ backgroundColor: 'var(--ab-surface-elevated)' }}
                  >
                    <div className="flex items-center gap-1 flex-wrap">
                      {chatNodes.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleToggleDirectWire(node.id, 'node', node.title)}
                          className={`px-1.5 py-0.5 rounded font-medium cursor-pointer whitespace-nowrap ${
                            wired ? 'text-[var(--ab-accent)] bg-[var(--ab-accent-soft)]' : 'hover:text-[var(--ab-text)]'
                          }`}
                        >
                          {wired ? tUi('board:auto.wired') : tUi('board:auto.wire')}
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid={`card-dictate-btn-${node.id}`}
                        title={tUi('board:canvas.dictateWithVoiceDirectlyIntoThis')}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => handleToggleDirectDictation(node)}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer whitespace-nowrap transition-colors ${
                          dictatingNodeId === node.id
                            ? 'bg-red-500/20 text-red-300 border border-red-500/50 animate-pulse'
                            : 'hover:text-[var(--ab-text)]'
                        }`}
                      >
                        {dictatingNodeId === node.id ? (
                          <Square className="w-3 h-3 fill-current" />
                        ) : (
                          <Mic className="w-3 h-3" />
                        )}
                        {dictatingNodeId === node.id ? tUi('board:auto.stopMic') : tUi('board:auto.dictate')}
                      </button>
                      <button
                        type="button"
                        data-testid={`card-attach-btn-${node.id}`}
                        title={tUi('board:canvas.attachMusicTrackAudioImageOr')}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          pendingAttachNodeIdRef.current = node.id;
                          cardAttachInputRef.current?.click();
                        }}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:text-[#38bdf8] cursor-pointer whitespace-nowrap"
                      >
                        <Paperclip className="w-3 h-3" />{tUi('board:canvas.musicFile')}{' '}</button>
                      {(node.kind === 'link' ||
                        node.kind === 'note' ||
                        node.kind === 'voice' ||
                        node.kind === 'file' ||
                        node.kind === 'website' ||
                        node.kind === 'mindmap') && (
                        <button
                          type="button"
                          disabled={isMindmapping || node.content.trim().length < 15}
                          onClick={() => void handleNodeToMindmap(node)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:text-[var(--ab-text)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          {isMindmapping ? <Loader2 className="w-3 h-3 animate-spin" /> : <GitBranch className="w-3 h-3" />}{tUi('board:canvas.mindmap')}{' '}</button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onSaveToVault({
                            title: node.title,
                            content: node.content,
                            kind: node.kind === 'link' ? 'video' : node.kind === 'output' ? 'script' : 'note',
                            sourceUrl: node.sourceUrl,
                            platform: node.platform,
                          })
                        }
                        title={tUi('board:canvas.saveCardToVault')}
                        className="p-1 rounded hover:text-[var(--ab-text)] cursor-pointer"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                      </button>
                      {node.kind === 'output' && (
                        <>
                          {onOpenTeleprompter && (
                            <button
                              type="button"
                              onClick={() => onOpenTeleprompter(node.title, node.content)}
                              title={tUi('board:canvas.recordWithVoiceTrackedTeleprompter')}
                              className="p-1 rounded hover:text-rose-400 cursor-pointer"
                            >
                              <Mic className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSendToScriptStudio(node.title, node.content)}
                            title={tUi('board:canvas.sendToScriptStudio')}
                            className="p-1 rounded hover:text-[var(--ab-text)] cursor-pointer"
                          >
                            <Film className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSendToCarouselStudio(node.title, node.content)}
                            title={tUi('board:canvas.sendToCarouselDesigner')}
                            className="p-1 rounded hover:text-[var(--ab-text)] cursor-pointer"
                          >
                            <Layers className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenRepurposeWithText(node.title, node.content)}
                            title={tUi('board:canvas.sendToRepurpose')}
                            className="p-1 rounded hover:text-[var(--ab-text)] cursor-pointer"
                          >
                            <Repeat2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                )}

                {/* Output Port (Mounted only when wired or node actions are revealed) */}
                {(wired || showNodeActions) && (
                  <button
                    type="button"
                    aria-label={tUi('board:auto.dragWireFrom', { v1: node.title })}
                    title={tUi('board:canvas.dragToAiChatInputPort2')}
                    onPointerDown={(e) =>
                      handleStartWireFrom(
                        node.id,
                        'node',
                        node.title,
                        node.x + node.width,
                        node.y + getBoardNodeVisualHeight(node, measuredNodeHeightsRef.current) / 2,
                        e
                      )
                    }
                    className={`absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border flex items-center justify-center shadow cursor-crosshair hover:scale-110 transition-all ${
                      wired || isSelected
                        ? 'border-[#38bdf8] bg-[#38bdf8] text-[#0B0C0E]'
                        : 'border-[var(--ab-card-border)] bg-[var(--ab-surface-elevated)] text-[var(--ab-muted)]'
                    }`}
                  >
                    <Plus className="w-2.5 h-2.5" />
                  </button>
                )}

                {/* Resize Handle (Contextual reveal) */}
                {!isNodeCollapsed && showNodeActions && (
                  <div
                    onPointerDown={(e) => handleStartResize('node', node.id, node.width, node.height, e)}
                    className="absolute right-0.5 bottom-0.5 w-3.5 h-3.5 cursor-nwse-resize opacity-55 hover:opacity-100 flex items-end justify-end p-0.5"
                  >
                    <div className="w-2 h-2 border-r-2 border-b-2 border-[var(--ab-muted)] rounded-br-sm" />
                  </div>
                )}
              </div>
            );
          })}

          {/* 4. Marquee Selection Box */}
          {marqueeDraft && (
            <div
              className="pointer-events-none absolute border-2 border-dashed border-[var(--ab-accent)] bg-[var(--ab-accent)]/10 rounded-lg"
              style={{
                left: Math.min(marqueeDraft.startX, marqueeDraft.currentX),
                top: Math.min(marqueeDraft.startY, marqueeDraft.currentY),
                width: Math.abs(marqueeDraft.currentX - marqueeDraft.startX),
                height: Math.abs(marqueeDraft.currentY - marqueeDraft.startY),
              }}
            />
          )}
        </div>

        {/* Mobile Horizontal Add-Block Toolbar (< 768px untouched) + Desktop Centered Bottom Floating Glass Toolbox Pill (>= 768px) */}
        {(() => {
          const idleToolClass = isLightTheme
            ? 'text-slate-600 hover:text-slate-950 hover:bg-slate-900/6 border-transparent'
            : 'text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.07] border-transparent';
          const activeToolClass = isLightTheme
            ? 'bg-[#38bdf8] text-white border-[#38bdf8] shadow-sm'
            : 'bg-[#191a1f] text-[#f7f8f8] border-white/[0.16]';

          const allToolItems: Array<{
            id: string;
            label: string;
            shortcut?: string;
            title: string;
            testId?: string;
            icon: React.ComponentType<{ className?: string }>;
            active?: boolean;
            accent?: boolean;
            dividerAfter?: boolean;
            desktopPrimary?: boolean;
            xlOnlyPrimary?: boolean;
            onClick: () => void;
          }> = [
            {
              id: 'select',
              label: 'Select',
              shortcut: 'V',
              title: 'Select / Marquee Box (V)',
              icon: MousePointer2,
              active: mode === 'select',
              desktopPrimary: true,
              onClick: () => setMode('select'),
            },
            {
              id: 'pan',
              label: 'Pan',
              shortcut: 'H',
              title: 'Pan Canvas (H or Space)',
              icon: Hand,
              active: mode === 'pan',
              dividerAfter: true,
              desktopPrimary: true,
              onClick: () => setMode('pan'),
            },
            {
              id: 'chat',
              label: 'AI Chat',
              shortcut: 'C',
              title: 'AI Chat Node (C)',
              testId: 'toolbar-add-chat',
              icon: MessageSquarePlus,
              accent: true,
              desktopPrimary: true,
              onClick: handleAddChatNode,
            },
            {
              id: 'note',
              label: 'Note',
              shortcut: 'T',
              title: 'Sticky Note Card (T)',
              testId: 'toolbar-add-note',
              icon: StickyNote,
              desktopPrimary: true,
              onClick: () => handleAddNote(),
            },
            {
              id: 'heading',
              label: 'Text',
              shortcut: 'A',
              title: 'Frameless Text Heading (A)',
              testId: 'toolbar-add-annotation',
              icon: Type,
              desktopPrimary: true,
              onClick: () => handleAddAnnotationNode(),
            },
            {
              id: 'image',
              label: 'Image',
              shortcut: 'I',
              title: 'Image Studio Card (I)',
              testId: 'toolbar-add-image-editor',
              icon: ImageIcon,
              desktopPrimary: true,
              onClick: handleAddImageEditorNode,
            },
            {
              id: 'link',
              label: 'Link',
              shortcut: 'S',
              title: 'Social Video / Meta Ad URL (S)',
              testId: 'toolbar-add-social',
              icon: Link2,
              desktopPrimary: true,
              onClick: () => {
                setLinkIngestMode('auto');
                setLinkModalOpen(true);
              },
            },
            {
              id: 'upload',
              label: 'Upload',
              shortcut: 'U',
              title: 'Upload Video, PDF, Audio, or Image (U)',
              testId: 'toolbar-add-upload',
              icon: FileText,
              desktopPrimary: true,
              onClick: () => setUploadModalOpen(true),
            },
            {
              id: 'group',
              label: 'Frame',
              shortcut: 'G',
              title: 'Frame / Group Container (G)',
              testId: 'toolbar-add-group',
              icon: FolderPlus,
              desktopPrimary: true,
              onClick: handleAddGroup,
            },
            {
              id: 'voice',
              label: 'Voice',
              shortcut: 'R',
              title: 'Voice Note (R)',
              testId: 'toolbar-add-voice',
              icon: Mic,
              desktopPrimary: false,
              xlOnlyPrimary: true,
              onClick: handleAddVoiceCard,
            },
            {
              id: 'post',
              label: 'Post',
              title: 'Add Content Post Card',
              testId: 'toolbar-add-post',
              icon: FilePlus2,
              desktopPrimary: false,
              onClick: handleAddContentProjectNode,
            },
            {
              id: 'web',
              label: 'Web',
              shortcut: 'W',
              title: 'Website Scraper (W)',
              testId: 'toolbar-add-website',
              icon: Globe,
              desktopPrimary: false,
              onClick: () => {
                setLinkIngestMode('landing-page');
                setLinkModalOpen(true);
              },
            },
            {
              id: 'mindmap',
              label: 'Mindmap',
              shortcut: 'M',
              title: 'Mindmap Starter Node (M)',
              testId: 'toolbar-add-mindmap',
              icon: GitBranch,
              desktopPrimary: false,
              onClick: handleAddStarterMindmapNode,
            },
          ];

          const primaryDesktopTools = allToolItems.filter((t) => t.desktopPrimary);
          const extraDesktopTools = allToolItems.filter((t) => !t.desktopPrimary);
          const dividerColor = isLightTheme ? 'bg-slate-900/12' : 'bg-white/[0.10]';

          return (
            <>
              {/* Mobile-Only Unscaled Selected-Node Action Bar (>= 44x44px touch targets, Delete separated cleanly) */}
              {selectedNodeId && (() => {
                const activeSelectedNode = board.nodes.find((n) => n.id === selectedNodeId);
                if (!activeSelectedNode) return null;
                return (
                  <div
                    data-testid="mobile-selected-node-actions"
                    className={`md:hidden absolute bottom-[126px] left-3 right-3 ${LAYER_CLASS.CANVAS_HUD}`}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <div className={`ab-toolbar flex items-center gap-1.5 p-1.5 rounded-2xl border ${canvasGlassClass}`}>
                      <button
                        type="button"
                        data-testid="mobile-node-action-focus"
                        aria-label={tUi('board:canvas.focusModeF')}
                        onClick={() => setFullscreenNodeId(activeSelectedNode.id)}
                        className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl border border-white/[0.12] bg-[#191a1f] text-[#f7f8f8] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Maximize2 className="w-4 h-4 shrink-0" />
                        <span>{tUi('board:canvas.focus')}</span>
                      </button>
                      {activeSelectedNode.kind !== 'chat' && (
                        <button
                          type="button"
                          data-testid="mobile-node-action-mindmap"
                          disabled={Boolean(mindmapLoadingId)}
                          onClick={() => void handleNodeToMindmap(activeSelectedNode)}
                          className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl border border-white/[0.12] bg-[#191a1f] text-[#f7f8f8] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          <GitBranch className="w-4 h-4 shrink-0" />
                          <span>{tUi('board:canvas.mindmap')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="mobile-node-action-duplicate"
                        aria-label={tUi('board:auto.duplicateCard', { v1: activeSelectedNode.title })}
                        onClick={() => handleDuplicateNode(activeSelectedNode.id)}
                        className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl border border-white/[0.12] bg-[#191a1f] text-[#f7f8f8] text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
                      >
                        <Copy className="w-4 h-4 shrink-0" />
                      </button>
                      <div className="ml-auto pl-2 border-l border-white/[0.12] shrink-0">
                        <button
                          type="button"
                          data-testid="mobile-node-action-delete"
                          aria-label={tUi('board:auto.deleteCard', { v1: activeSelectedNode.title })}
                          onClick={() => handleDeleteNode(activeSelectedNode.id)}
                          className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-300 inline-flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Mobile-Only Bottom Horizontal Add-Block Strip (>= 44x44px touch targets, zero Post clipping) */}
              <div
                data-testid="canvas-tool-strip-mobile"
                className={`md:hidden absolute bottom-[64px] left-3 right-3 ${LAYER_CLASS.CANVAS_HUD}`}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div
                  className={`ab-toolbar flex flex-row items-center justify-start gap-1.5 px-2 py-1.5 rounded-2xl border overflow-x-auto no-scrollbar ${canvasGlassClass}`}
                >
                  {allToolItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={item.title}
                        aria-label={item.label}
                        data-testid={item.testId}
                        onClick={item.onClick}
                        className={`min-w-[44px] min-h-[44px] px-2 rounded-xl border flex items-center justify-center cursor-pointer shrink-0 transition-colors active:scale-95 ${
                          item.active
                            ? activeToolClass
                            : item.accent
                              ? 'text-[#f7f8f8] bg-[#191a1f] border-white/[0.14]'
                              : idleToolClass
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Unified Desktop Bottom Control Bar (>= 768px): Folders | Centered Toolbox | Board Library — zero collision at 961px & 1440px */}
              <div
                data-testid="aiboard-unified-bottom-bar"
                className={`hidden md:flex items-end justify-between gap-1.5 xl:gap-3 pointer-events-none absolute inset-x-0 bottom-3.5 xl:bottom-5 z-30 pr-3 xl:pr-5 ${
                  isBoardFullscreen ? 'pl-3 xl:pl-5' : 'pl-[136px] xl:pl-[140px]'
                }`}
              >
                <div className="flex items-end shrink-0">{bottomLeftSlot}</div>

                {/* Desktop Centered Bottom Floating Glass Toolbox Pill (>= 768px) */}
                <div
                  ref={desktopToolbarWrapperRef}
                  data-testid="canvas-tool-strip"
                  data-tools-size={toolsSize}
                  onPointerDown={(e) => e.stopPropagation()}
                  onWheel={(e) => e.stopPropagation()}
                  className={`ab-toolbar pointer-events-auto flex items-center gap-0.5 xl:gap-1 rounded-2xl border px-1.5 xl:px-2 py-1 xl:py-1.5 select-none shrink-0 ${canvasGlassClass}`}
                >
                {primaryDesktopTools.map((item) => {
                  const Icon = item.icon;
                  return (
                    <React.Fragment key={item.id}>
                      <div className="relative group shrink-0">
                        <button
                          type="button"
                          aria-label={item.label}
                          aria-pressed={item.active}
                          data-testid={item.testId}
                          onClick={item.onClick}
                          className={`w-[26px] h-7 xl:w-8 xl:h-8 rounded-xl border flex items-center justify-center cursor-pointer transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8]/70 ${
                            item.active
                              ? activeToolClass
                              : item.accent
                                ? isLightTheme
                                  ? 'text-[#38bdf8] hover:bg-sky-500/12 border-transparent'
                                  : 'text-[#38bdf8] hover:bg-[#38bdf8]/15 border-transparent'
                                : idleToolClass
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 xl:w-4 xl:h-4 shrink-0 transition-transform duration-150 ease-out group-hover:scale-110 group-active:scale-90" />
                        </button>
                        <div
                          role="tooltip"
                          className={`pointer-events-none absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 z-50 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 ${
                            isLightTheme
                              ? 'bg-white/95 border-slate-900/12 text-slate-900 shadow-lg'
                              : 'bg-[#0B0D10]/95 border-white/[0.12] text-[#F8FAFC] shadow-2xl'
                          }`}
                        >
                          {item.label}
                          {item.shortcut && (
                            <span className="ml-1.5 font-mono text-[10px] opacity-55">
                              {item.shortcut}
                            </span>
                          )}
                        </div>
                      </div>
                      {item.dividerAfter && (
                        <div className={`w-px h-4 xl:h-5 mx-0.5 shrink-0 ${dividerColor}`} aria-hidden="true" />
                      )}
                    </React.Fragment>
                  );
                })}

                {/* + More Tools Slide-Up Popover (Voice, Post, Web, Mindmap, AI Suggest, Tidy, Shortcuts) */}
                <div ref={moreToolsRef} className="relative group shrink-0">
                  <button
                    type="button"
                    data-testid="canvas-toolbox-more-btn"
                    aria-label={tUi('board:canvas.moreBoardTools')}
                    aria-expanded={moreToolsOpen}
                    onClick={() => setMoreToolsOpen((o) => !o)}
                    className={`w-[26px] h-7 xl:w-8 xl:h-8 rounded-xl border flex items-center justify-center cursor-pointer transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8]/70 ${
                      moreToolsOpen ? activeToolClass : idleToolClass
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 xl:w-4 xl:h-4 shrink-0 transition-transform duration-150 ease-out group-hover:scale-110 group-active:scale-90" />
                  </button>
                  {!moreToolsOpen && (
                    <div
                      role="tooltip"
                      className={`pointer-events-none absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 z-50 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 ${
                        isLightTheme
                          ? 'bg-white/95 border-slate-900/12 text-slate-900 shadow-lg'
                          : 'bg-[#0B0D10]/95 border-white/[0.12] text-[#F8FAFC] shadow-2xl'
                      }`}
                    >{tUi('board:canvas.moreTools')}{' '}</div>
                  )}

                  {moreToolsOpen && (
                    <div
                      data-testid="canvas-toolbox-more-menu"
                      onWheel={(e) => e.stopPropagation()}
                      className={`absolute bottom-[calc(100%+12px)] left-1/2 -translate-x-1/2 z-50 w-56 rounded-2xl border p-1.5 space-y-0.5 ${canvasGlassClass}`}
                    >
                      <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider opacity-55">{tUi('board:canvas.addBlocks')}{' '}</div>
                      {extraDesktopTools.map((tool) => {
                        const Icon = tool.icon;
                        return (
                          <button
                            key={tool.id}
                            type="button"
                            data-testid={tool.testId}
                            onClick={() => {
                              tool.onClick();
                              setMoreToolsOpen(false);
                            }}
                            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                              isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5 opacity-80 shrink-0" />
                            <span className="truncate">{tool.label}</span>
                            {tool.shortcut && (
                              <span className="ml-auto font-mono text-[10px] opacity-50">
                                {tool.shortcut}
                              </span>
                            )}
                          </button>
                        );
                      })}
                      <div className={`my-1 h-px ${dividerColor}`} />
                      <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider opacity-55">{tUi('board:canvas.canvasHelpers')}{' '}</div>
                      {nextGuidedStep && (
                        <button
                          type="button"
                          data-testid="board-guided-next-step-btn"
                          onClick={() => {
                            handleAdvanceGuidedStep(null);
                            setMoreToolsOpen(false);
                          }}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                            isLightTheme ? 'text-[#38bdf8] hover:bg-sky-500/10' : 'text-[#38bdf8] hover:bg-[#38bdf8]/12'
                          }`}
                        >
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{nextGuidedStep.buttonLabel}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="board-ai-suggest-next-step-btn"
                        disabled={isSuggestingNextStep}
                        onClick={() => {
                          setMoreToolsOpen(false);
                          void handleAiSuggestNextStep();
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 ${
                          isLightTheme ? 'text-cyan-700 hover:bg-cyan-500/10' : 'text-cyan-300 hover:bg-cyan-500/12'
                        }`}
                      >
                        {isSuggestingNextStep ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{isSuggestingNextStep ? tUi('board:auto.analyzingBoard') : tUi('board:auto.aiSuggestNextStep')}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="ai-board-tidy-btn"
                        onClick={() => {
                          handleTidyBoard();
                          setMoreToolsOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                          isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                        }`}
                      >
                        <LayoutGrid className="w-3.5 h-3.5 opacity-80 shrink-0" />
                        <span>{tUi('board:canvas.tidyBoardLayout')}</span>
                      </button>
                      {chatNodes[0] && (
                        <button
                          type="button"
                          onClick={() => {
                            handleCenterOnNode(chatNodes[0]);
                            setMoreToolsOpen(false);
                          }}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                            isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                          }`}
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5 opacity-80 shrink-0" />
                          <span>{tUi('board:canvas.focusAiChatNode')}</span>
                          <span className="ml-auto font-mono text-[10px] opacity-50">Z</span>
                        </button>
                      )}
                      {onOpenShortcuts && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenShortcuts();
                            setMoreToolsOpen(false);
                          }}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                            isLightTheme ? 'hover:bg-slate-900/6' : 'hover:bg-white/[0.07]'
                          }`}
                        >
                          <Keyboard className="w-3.5 h-3.5 opacity-80 shrink-0" />
                          <span>{tUi('board:canvas.keyboardShortcuts')}</span>
                          <span className="ml-auto font-mono text-[10px] opacity-50">?</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Hairline Divider + Compact Undo / Redo */}
                <div className={`w-px h-4 xl:h-5 mx-0.5 shrink-0 ${dividerColor}`} aria-hidden="true" />
                <div className="relative group shrink-0">
                  <button
                    type="button"
                    data-testid="ai-board-undo-btn"
                    disabled={undoStack.length === 0}
                    aria-label={tUi('board:canvas.undo')}
                    onClick={handleUndo}
                    className={`w-[26px] h-7 xl:w-8 xl:h-8 rounded-xl border flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-default transition-colors ${idleToolClass}`}
                  >
                    <Undo2 className="w-3.5 h-3.5 transition-transform duration-150 group-hover:scale-110" />
                  </button>
                  <div
                    role="tooltip"
                    className={`pointer-events-none absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 z-50 px-2 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 ${
                      isLightTheme
                        ? 'bg-white/95 border-slate-900/12 text-slate-900 shadow-lg'
                        : 'bg-[#0B0D10]/95 border-white/[0.12] text-[#F8FAFC] shadow-2xl'
                    }`}
                  >{tUi('board:canvas.undo')}{' '}<span className="ml-1 font-mono text-[10px] opacity-55">⌘Z</span>
                  </div>
                </div>
                <div className="relative group shrink-0">
                  <button
                    type="button"
                    data-testid="ai-board-redo-btn"
                    disabled={redoStack.length === 0}
                    aria-label={tUi('board:canvas.redo')}
                    onClick={handleRedo}
                    className={`w-[26px] h-7 xl:w-8 xl:h-8 rounded-xl border flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-default transition-colors ${idleToolClass}`}
                  >
                    <Redo2 className="w-3.5 h-3.5 transition-transform duration-150 group-hover:scale-110" />
                  </button>
                  <div
                    role="tooltip"
                    className={`pointer-events-none absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 z-50 px-2 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 ${
                      isLightTheme
                        ? 'bg-white/95 border-slate-900/12 text-slate-900 shadow-lg'
                        : 'bg-[#0B0D10]/95 border-white/[0.12] text-[#F8FAFC] shadow-2xl'
                    }`}
                  >{tUi('board:canvas.redo')}{' '}<span className="ml-1 font-mono text-[10px] opacity-55">⌘⇧Z</span>
                  </div>
                </div>

                {/* Hairline Divider + Compact Zoom - / % / + / Fit */}
                <div className={`w-px h-4 xl:h-5 mx-0.5 shrink-0 ${dividerColor}`} aria-hidden="true" />
                <div className="flex items-center gap-0.5 font-mono text-[10px] xl:text-[11px] tabular-nums shrink-0">
                  <div className="relative group">
                    <button
                      type="button"
                      aria-label={tUi('board:canvas.zoomOut')}
                      onClick={() => handleZoomBy(-0.12)}
                      className={`w-6 h-7 xl:w-7 xl:h-8 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${idleToolClass}`}
                    >
                      <ZoomOut className="w-3.5 h-3.5 transition-transform duration-150 group-hover:scale-110" />
                    </button>
                    <div
                      role="tooltip"
                      className={`pointer-events-none absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 z-50 px-2 py-1 rounded-lg border font-sans text-[11px] font-medium whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 ${
                        isLightTheme
                          ? 'bg-white/95 border-slate-900/12 text-slate-900 shadow-lg'
                          : 'bg-[#0B0D10]/95 border-white/[0.12] text-[#F8FAFC] shadow-2xl'
                      }`}
                    >{tUi('board:canvas.zoomOut2')}{' '}</div>
                  </div>
                  <button
                    type="button"
                    aria-label={tUi('board:canvas.fitBoardToView')}
                    title={tUi('board:canvas.resetFitView1')}
                    onClick={() => handleFitViewport()}
                    className={`px-1 xl:px-1.5 h-7 xl:h-8 min-w-[34px] xl:min-w-[40px] rounded-xl border text-center cursor-pointer transition-colors ${idleToolClass}`}
                  >
                    {Math.round(viewport.zoom * 100)}%
                  </button>
                  <div className="relative group">
                    <button
                      type="button"
                      aria-label={tUi('board:canvas.zoomIn')}
                      onClick={() => handleZoomBy(0.12)}
                      className={`w-6 h-7 xl:w-7 xl:h-8 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${idleToolClass}`}
                    >
                      <ZoomIn className="w-3.5 h-3.5 transition-transform duration-150 group-hover:scale-110" />
                    </button>
                    <div
                      role="tooltip"
                      className={`pointer-events-none absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 z-50 px-2 py-1 rounded-lg border font-sans text-[11px] font-medium whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 ${
                        isLightTheme
                          ? 'bg-white/95 border-slate-900/12 text-slate-900 shadow-lg'
                          : 'bg-[#0B0D10]/95 border-white/[0.12] text-[#F8FAFC] shadow-2xl'
                      }`}
                    >{tUi('board:canvas.zoomIn2')}{' '}</div>
                  </div>
                  <div className="relative group">
                    <button
                      type="button"
                      aria-label={tUi('board:canvas.fitBoardToView')}
                      onClick={() => handleFitViewport()}
                      className={`w-[26px] h-7 xl:w-8 xl:h-8 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${idleToolClass}`}
                    >
                      <Maximize2 className="w-3.5 h-3.5 transition-transform duration-150 group-hover:scale-110" />
                    </button>
                    <div
                      role="tooltip"
                      className={`pointer-events-none absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 z-50 px-2 py-1 rounded-lg border font-sans text-[11px] font-medium whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 ${
                        isLightTheme
                          ? 'bg-white/95 border-slate-900/12 text-slate-900 shadow-lg'
                          : 'bg-[#0B0D10]/95 border-white/[0.12] text-[#F8FAFC] shadow-2xl'
                      }`}
                    >{tUi('board:canvas.fitView')}{' '}<span className="ml-1 font-mono text-[10px] opacity-55">1</span>
                    </div>
                  </div>
                </div>
                </div>

                <div className="flex items-end justify-end shrink-0">{bottomRightSlot}</div>
              </div>
            </>
          );
        })()}

        {/* Active Upload / AI Suggestion Popovers (Floats cleanly above centered Toolbox only when active — zero permanent clutter) */}
        {(videoUploadProgress || suggestStepError || aiNextStepSuggestion) && (
          <div
            ref={guidedDockRef}
            data-testid="board-guided-dock"
            data-orientation={guidedDockLayout.orientation}
            className={`ab-toolbar flex flex-col items-center gap-2 absolute bottom-[78px] left-1/2 -translate-x-1/2 ${LAYER_CLASS.CANVAS_HUD} max-w-[92vw]`}
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
          >
            {videoUploadProgress && (
              <div
                data-testid="board-video-upload-progress"
                className={`w-80 rounded-xl border border-pink-500/40 px-3 py-2 text-xs space-y-1.5 ${canvasGlassClass}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold truncate">{videoUploadProgress.fileName}</span>
                  <span className="font-mono text-[10px] text-pink-400 tabular-nums">
                    {videoUploadProgress.percent}%
                  </span>
                </div>
                <div className="text-[11px] opacity-70">{videoUploadProgress.stage}</div>
                <div className="w-full h-1.5 rounded-full bg-black/40 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-pink-500 to-sky-400 transition-all"
                    style={{ width: `${videoUploadProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {suggestStepError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 backdrop-blur-xl px-3 py-2 text-xs text-rose-200 flex items-center gap-2 shadow-xl">
                <span>{suggestStepError}</span>
                <button
                  type="button"
                  aria-label={tUi('board:canvas.dismissSuggestionError')}
                  onClick={() => setSuggestStepError(null)}
                  className="cursor-pointer hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {aiNextStepSuggestion && (
              <div
                data-testid="board-ai-next-step-popover"
                className={`w-[420px] max-w-[90vw] rounded-2xl border border-cyan-500/50 p-3.5 space-y-2.5 ${canvasGlassClass}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-400 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />{' '}{tUi('board:canvas.aiRecommendedNextInformationGroup')}{' '}</div>
                    <h4 className="text-sm font-bold mt-0.5 flex items-center gap-1.5">
                      <span>{aiNextStepSuggestion.icon}</span>
                      <span>{aiNextStepSuggestion.groupTitle}</span>
                    </h4>
                  </div>
                  <button
                    type="button"
                    aria-label={tUi('board:canvas.closeAiSuggestion')}
                    onClick={() => setAiNextStepSuggestion(null)}
                    className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs opacity-75 leading-relaxed">
                  {aiNextStepSuggestion.rationale}
                </p>
                <div className="space-y-1.5">
                  {aiNextStepSuggestion.starterCards.map((c, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[var(--ab-border)] px-2.5 py-2 text-[11px]"
                      style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                    >
                      <div className="font-semibold text-[var(--ab-text)]">{c.title}</div>
                      <div className="text-[var(--ab-muted)] line-clamp-2 mt-0.5">{c.content}</div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setAiNextStepSuggestion(null)}
                    className="px-3 py-1.5 rounded-xl border border-[var(--ab-border)] text-xs opacity-75 hover:opacity-100 cursor-pointer"
                  >{tUi('board:canvas.dismiss')}{' '}</button>
                  <button
                    type="button"
                    data-testid="board-apply-ai-suggestion-btn"
                    onClick={() => handleAdvanceGuidedStep(aiNextStepSuggestion)}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: aiNextStepSuggestion.accentColor || '#2BB3C0' }}
                  >
                    <Plus className="w-3.5 h-3.5" />{tUi('board:canvas.addSuggestedStepToBoard')}{' '}</button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Mobile-Only Canvas Control Bar (>= 44x44px touch targets, separated from top-left Search) */}
        <div
          className={`ab-toolbar md:hidden absolute top-3 right-3 max-w-[calc(100vw-72px)] overflow-x-auto no-scrollbar flex items-center gap-0.5 px-1.5 py-1 rounded-2xl border ${LAYER_CLASS.CANVAS_HUD} text-xs font-mono tabular-nums ${canvasGlassClass}`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            disabled={undoStack.length === 0}
            title={tUi('board:canvas.undoZ')}
            aria-label={tUi('board:canvas.undo')}
            onClick={handleUndo}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl opacity-80 hover:opacity-100 disabled:opacity-30 cursor-pointer shrink-0"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            title={tUi('board:canvas.redoZ')}
            aria-label={tUi('board:canvas.redo')}
            onClick={handleRedo}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl opacity-80 hover:opacity-100 disabled:opacity-30 cursor-pointer shrink-0"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <div
            className={`w-px h-5 mx-0.5 shrink-0 ${isLightTheme ? 'bg-slate-900/12' : 'bg-white/[0.12]'}`}
          />
          <button
            type="button"
            aria-label={tUi('board:canvas.zoomOut')}
            onClick={() => handleZoomBy(-0.12)}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="px-1 min-w-[38px] text-center shrink-0">{Math.round(viewport.zoom * 100)}%</span>
          <button
            type="button"
            aria-label={tUi('board:canvas.zoomIn')}
            onClick={() => handleZoomBy(0.12)}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <div
            className={`w-px h-5 mx-0.5 shrink-0 ${isLightTheme ? 'bg-slate-900/12' : 'bg-white/[0.12]'}`}
          />
          <button
            type="button"
            data-testid="mobile-board-fit-btn"
            aria-label={tUi('board:canvas.fitBoardToView')}
            title={tUi('board:canvas.fitView1')}
            onClick={() => handleFitViewport()}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center gap-1 px-2.5 rounded-xl opacity-90 hover:opacity-100 cursor-pointer whitespace-nowrap font-sans font-medium shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />{' '}{tUi('board:canvas.fit')}{' '}</button>
        </div>

        {/* Wire Hint */}
        {wireDraft && (
          <div
            className={`ab-toolbar absolute bottom-14 md:bottom-[78px] left-3 md:left-1/2 md:-translate-x-1/2 px-3 py-1.5 rounded-xl border border-[var(--ab-accent)] text-xs font-medium shadow-lg ${LAYER_CLASS.CANVAS_HUD}`}
            style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
          >{tUi('board:canvas.wiring')}{' '}<strong>{wireDraft.sourceLabel}</strong>{' '}{tUi('board:canvas.clickTheLeft')}{' '}<span className="font-mono">+</span>{' '}{tUi('board:canvas.portOnAnyAiChatCard')}{' '}</div>
        )}
      </div>

      {/* Group Icon Picker Popover (Portaled, Clamped, Auto-Dismissed) */}
      <AnchoredPopover
        isOpen={Boolean(groupEmojiOpenId)}
        anchorRef={activeEmojiAnchorRef}
        onClose={() => setGroupEmojiOpenId(null)}
        overlayId={`group-emoji-${groupEmojiOpenId || 'none'}`}
        preferredSide="bottom"
        preferredAlign="start"
        estimatedWidth={210}
        estimatedHeight={44}
        className="flex items-center gap-1 p-1 rounded-lg border border-[var(--ab-border)] shadow-xl"
        style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
        ariaLabel={tUi('board:ariaLabels.chooseGroupIcon')}
      >
        {GROUP_EMOJIS.map((em) => (
          <button
            key={em}
            type="button"
            onClick={() => {
              const targetId = groupEmojiOpenId;
              if (targetId) {
                onChangeBoard((prev) => ({
                  ...prev,
                  groups: prev.groups.map((g) => (g.id === targetId ? { ...g, icon: em } : g)),
                }));
              }
              setGroupEmojiOpenId(null);
            }}
            className="p-1 rounded hover:bg-[var(--ab-accent-soft)] cursor-pointer text-sm"
          >
            {em}
          </button>
        ))}
      </AnchoredPopover>

      {/* Node Context Menu (Portaled at DROPDOWN_POPOVER z-50) */}
      {contextMenu && (
        <OverlayPortal
          tier="DROPDOWN_POPOVER"
          overlayId="canvas-node-context-menu"
          onForceClose={() => setContextMenu(null)}
        >
          <div
            className="fixed inset-0"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: Math.min(contextMenu.clientX, (typeof window !== 'undefined' ? window.innerWidth : 1000) - 188),
              top: Math.min(contextMenu.clientY, (typeof window !== 'undefined' ? window.innerHeight : 700) - 210),
              backgroundColor: 'var(--ab-surface)',
            }}
            className={`fixed ${LAYER_CLASS.DROPDOWN_POPOVER} w-44 rounded-xl border border-[var(--ab-border)] shadow-2xl p-1 text-xs`}
          >
            {[
              {
                label: 'Fullscreen Focus (F)',
                action: () => setFullscreenNodeId(contextMenu.nodeId),
              },
              {
                label: 'Duplicate Card',
                action: () => handleDuplicateNode(contextMenu.nodeId),
              },
              {
                label: 'Save to Vault',
                action: () => {
                  const n = board.nodes.find((x) => x.id === contextMenu.nodeId);
                  if (n) {
                    onSaveToVault({
                      title: n.title,
                      content: n.content,
                      kind: n.kind === 'link' ? 'video' : n.kind === 'output' ? 'script' : 'note',
                      sourceUrl: n.sourceUrl,
                      platform: n.platform,
                    });
                  }
                },
              },
              {
                label: 'Delete Card',
                danger: true,
                action: () => handleDeleteNode(contextMenu.nodeId),
              },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  item.action();
                  setContextMenu(null);
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg cursor-pointer ${
                  item.danger
                    ? 'text-rose-400 hover:bg-rose-500/10'
                    : 'text-[var(--ab-text)] hover:bg-[var(--ab-accent-soft)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </OverlayPortal>
      )}

      {/* Fullscreen Focus Modal (Portaled at MODAL_DIALOG z-70) */}
      {fullscreenNode && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="canvas-fullscreen-node-modal"
          onForceClose={() => setFullscreenNodeId(null)}
          lockScroll
        >
          <div
            className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8`}
            onClick={() => setFullscreenNodeId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-4xl h-[86dvh] rounded-2xl border border-[var(--ab-border)] shadow-2xl flex flex-col overflow-hidden"
              style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
            >
              {fullscreenNode.kind === 'chat' ? (
                <AiBoardChatNode
                  board={board}
                  node={fullscreenNode}
                  brands={brands}
                  customPrompts={customPrompts}
                  pinnedPromptIds={pinnedPromptIds}
                  ultraEcoMode={ultraEcoMode}
                  isWireTargetActive={false}
                  mobileFullScreen
                  suppressComposer={Boolean(copilotOpen || usingEmbeddedAgentPane)}
                  onFocusCopilot={usingEmbeddedAgentPane ? onFocusEmbeddedAgent : onToggleCopilot}
                  onStartDrag={() => {}}
                  onStartResize={() => {}}
                  onCompleteWireToChat={() => {}}
                  onUpdateNode={handleUpdateNode}
                  onDeleteNode={handleDeleteNode}
                  onForkChat={handleForkChat}
                  onSpawnOutputCard={handleSpawnOutputCard}
                  onSpawnMindmap={handleSpawnMindmapFromChat}
                  onSaveToVault={(payload) => onSaveToVault(payload)}
                  onSendToScriptStudio={onSendToScriptStudio}
                  onSendToCarouselStudio={onSendToCarouselStudio}
                  onOpenRepurposeWithText={onOpenRepurposeWithText}
                  onGeneratingStateChange={(cid, gen) =>
                    setGeneratingChatIds((prev) => ({ ...prev, [cid]: gen }))
                  }
                  isFullscreen
                  onToggleFullscreen={() => setFullscreenNodeId(null)}
                  onOpenApiModal={onOpenApiModal}
                  customSkills={customSkills}
                  activeSkillId={activeSkillId}
                  onSelectSkill={onSelectSkill}
                  onOpenSkillTrainer={onOpenSkillTrainer}
                  onWireAllToChat={handleWireAllToChat}
                  onTogglePauseEdge={handleToggleEdgePaused}
                  onOpenTeleprompter={onOpenTeleprompter}
                  onCreateReadyPostFromChat={handleCreateReadyPostFromChat}
                  workspaceMentionCatalog={workspaceMentionCatalog}
                  cameraGear={cameraGear}
                  activeProfileId={activeProfileId}
                  activeProfileName={activeProfileName}
                  activePersonalization={activePersonalization}
                  creatorMemory={creatorMemory}
                  onApplyBrainPreferencesUpdate={onApplyBrainPreferencesUpdate}
                />
              ) : (
                <>
                  <div
                    className="px-5 py-3.5 border-b border-[var(--ab-border)] flex items-center justify-between gap-3"
                    style={{ backgroundColor: 'var(--ab-surface-elevated)' }}
                  >
                    <AutoResizeTextarea
                      minHeight={28}
                      maxHeight={108}
                      rows={1}
                      value={fullscreenNode.title}
                      onChange={(e) => handleUpdateNode(fullscreenNode.id, { title: e.target.value })}
                      className="bg-transparent text-base font-bold leading-snug focus:outline-none flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => setFullscreenNodeId(null)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--ab-border)] text-xs font-semibold cursor-pointer"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />{' '}{tUi('board:canvas.exitFocusEsc')}{' '}</button>
                  </div>
                  <textarea
                    value={fullscreenNode.content}
                    onChange={(e) => handleUpdateNode(fullscreenNode.id, { content: e.target.value })}
                    className="flex-1 p-5 bg-transparent text-sm leading-relaxed resize-none focus:outline-none"
                  />
                </>
              )}
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* Add URL / Video / Meta Ad / Website Scraper Modal (Portaled at MODAL_DIALOG z-70) */}
      {linkModalOpen && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="canvas-link-modal"
          onForceClose={() => {
            pendingTargetGroupIdRef.current = null;
            setLinkModalOpen(false);
          }}
          lockScroll
        >
          <div
            className={`ab-toolbar fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/55 backdrop-blur-xs flex items-center justify-center p-4`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              pendingTargetGroupIdRef.current = null;
              setLinkModalOpen(false);
            }}
          >
            <form
              onSubmit={handleIngestUrlSubmit}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[calc(100dvh-24px)] overflow-y-auto rounded-2xl border border-[var(--ab-border)] shadow-2xl p-5 space-y-4"
              style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-[var(--ab-accent)]" />
                  <h3 className="text-base font-semibold">{tUi('board:canvas.addSocialVideoMetaAdOr')}</h3>
                </div>
                <button
                  type="button"
                  aria-label={tUi('board:canvas.closeUrlModal')}
                  onClick={() => {
                    pendingTargetGroupIdRef.current = null;
                    setLinkModalOpen(false);
                  }}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--ab-muted)]">{tUi('board:canvas.analysisMode')}</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'auto', label: 'Video / Social' },
                      { id: 'meta-ad', label: 'Meta Ad Library' },
                      { id: 'landing-page', label: 'Website Scraper' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setLinkIngestMode(m.id)}
                      className={`min-h-[40px] sm:min-h-0 px-2.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                        linkIngestMode === m.id
                          ? 'border-[var(--ab-accent)] text-white'
                          : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                      }`}
                      style={
                        linkIngestMode === m.id
                          ? { backgroundColor: 'var(--ab-accent)' }
                          : { backgroundColor: 'var(--ab-surface-subtle)' }
                      }
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--ab-muted)] mb-1">{tUi('board:canvas.publicUrl')}</label>
                  <input
                    type="url"
                    required
                    value={linkUrlInput}
                    onChange={(e) => setLinkUrlInput(e.target.value)}
                    placeholder={
                      linkIngestMode === 'meta-ad'
                        ? 'https://www.facebook.com/ads/library/?id=...'
                        : linkIngestMode === 'landing-page'
                          ? 'https://example.com/offer'
                          : 'https://instagram.com/reel/... or https://youtube.com/watch?v=...'
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-sm text-[var(--ab-text)] focus:outline-none focus:border-[var(--ab-accent)]"
                  />
                </div>
                {linkIngestMode !== 'landing-page' && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--ab-muted)] mb-1">{tUi('board:canvas.optionalTranscriptAdCopyOrNotes')}{' '}</label>
                    <AutoResizeTextarea
                      minHeight={80}
                      maxHeight={260}
                      rows={3}
                      value={linkNotesInput}
                      onChange={(e) => setLinkNotesInput(e.target.value)}
                      placeholder={tUi('board:canvas.pasteKeyHookLinesOrWhat')}
                      className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs text-[var(--ab-text)] leading-relaxed focus:outline-none focus:border-[var(--ab-accent)]"
                    />
                  </div>
                )}
              </div>

              {linkError && (
                <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
                  {linkError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    pendingTargetGroupIdRef.current = null;
                    setLinkModalOpen(false);
                  }}
                  className="min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-xl border border-[var(--ab-border)] text-xs font-medium text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                >{tUi('board:canvas.cancel')}{' '}</button>
                <button
                  type="submit"
                  disabled={isIngestingUrl || !linkUrlInput.trim()}
                  className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--ab-accent)' }}
                >
                  {isIngestingUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                  {isIngestingUrl
                    ? 'Analyzing...'
                    : linkIngestMode === 'landing-page'
                      ? tUi('board:auto.scrapeDropCard')
                      : tUi('board:auto.analyzeDropOnBoard')}
                </button>
              </div>
            </form>
          </div>
        </OverlayPortal>
      )}

      {/* Compressed Video & Multi-File Upload Modal (Portaled at MODAL_DIALOG z-70) */}
      {uploadModalOpen && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="canvas-upload-modal"
          onForceClose={() => {
            pendingTargetGroupIdRef.current = null;
            setUploadModalOpen(false);
          }}
          lockScroll
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={tUi('board:canvas.uploadVideoOrFilesWithAuto')}
            data-testid="board-upload-modal"
            className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/70 backdrop-blur-sm flex items-center justify-center p-4`}
            onClick={() => {
              pendingTargetGroupIdRef.current = null;
              setUploadModalOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[calc(100dvh-24px)] overflow-y-auto rounded-2xl border border-[var(--ab-border)] p-5 shadow-2xl space-y-4"
              style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold flex items-center gap-2">
                    <Film className="w-4 h-4 text-pink-400" />{tUi('board:canvas.uploadVideoOrFilesToBoard')}{' '}</h3>
                  <p className="text-xs text-[var(--ab-muted)] mt-0.5">{tUi('board:canvas.videosAreHeavilyCompressedClientSide')}{' '}</p>
                </div>
                <button
                  type="button"
                  aria-label={tUi('board:canvas.closeUploadModal')}
                  onClick={() => {
                    pendingTargetGroupIdRef.current = null;
                    setUploadModalOpen(false);
                  }}
                  className="p-1 text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--ab-muted)]">{tUi('board:canvas.autoHardCompressionLevelVideos')}{' '}</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'ultra-light', label: 'Ultra-Light', desc: '480p · ~92% smaller' },
                      { id: 'balanced', label: 'Balanced', desc: '720p · ~82% smaller' },
                      { id: 'keyframes-only', label: 'Keyframes', desc: '6 frames · ~99% smaller' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setCompressionPreset(p.id)}
                      className={`p-2 rounded-xl border text-left cursor-pointer transition-colors ${
                        compressionPreset === p.id
                          ? 'border-[var(--ab-accent)] text-[var(--ab-text)]'
                          : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                      }`}
                      style={{
                        backgroundColor:
                          compressionPreset === p.id
                            ? 'var(--ab-accent-soft)'
                            : 'var(--ab-surface-subtle)',
                      }}
                    >
                      <div className="text-xs font-semibold">{p.label}</div>
                      <div className="text-[10px] opacity-80">{p.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  data-testid="board-upload-choose-video-btn"
                  onClick={() => {
                    fileInputRef.current?.click();
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                  style={{ backgroundColor: 'var(--ab-accent)' }}
                >
                  <Film className="w-4 h-4" />{tUi('board:canvas.chooseVideoAnyFile')}{' '}</button>
                <button
                  type="button"
                  onClick={() => {
                    setUploadModalOpen(false);
                    imageInputRef.current?.click();
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--ab-border)] text-xs font-semibold text-[var(--ab-text)] hover:border-[var(--ab-accent)] inline-flex items-center justify-center gap-2 cursor-pointer"
                  style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                >
                  <ImageIcon className="w-4 h-4 text-cyan-400" />{tUi('board:canvas.uploadReferenceImage')}{' '}</button>
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}
    </div>
  );
};
