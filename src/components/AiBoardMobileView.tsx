import React, { useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  FileText,
  Film,
  FolderPlus,
  GitBranch,
  Layers,
  Library,
  Link2,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  Play,
  Plus,
  Repeat2,
  Square,
  StickyNote,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AiBoard,
  AiBoardGroup,
  AiBoardNode,
  BoardChatToolMode,
  BrandProfile,
  MindmapStructure,
  ReadyProjectPayload,
  SlashPromptItem,
} from '../types/aiBoard';
import type { ProductionFormat } from '../types/script';
import { getGroupMemberNodeIds, resolveVideoEmbedInfo } from '../utils/aiBoardUtils';
import { AiBoardChatNode } from './AiBoardChatNode';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { sanitizeObsidianBoardAccentColor } from '../utils/qaWave3Helpers';

export type MobileBoardTab = 'chat' | 'sources' | 'canvas';

interface AiBoardMobileViewProps {
  board: AiBoard;
  brands: BrandProfile[];
  activeBrand: BrandProfile;
  mobileTab: MobileBoardTab;
  onChangeMobileTab: (tab: MobileBoardTab) => void;
  customPrompts?: SlashPromptItem[];
  pinnedPromptIds?: string[];
  ultraEcoMode: boolean;
  pendingPrompt?: { text: string; toolMode?: BoardChatToolMode; id: number } | null;
  onConsumePendingPrompt?: () => void;
  recordingNodeId: string | null;
  recordingSeconds: number;
  transcribingNodeId: string | null;
  mindmapLoadingId: string | null;
  isIngestingMedia: boolean;
  isSourceWiredToPrimary: (sourceId: string, sourceType: 'node' | 'group') => boolean;
  onToggleDirectWire: (sourceId: string, sourceType: 'node' | 'group', sourceLabel: string) => void;
  onUpdateNode: (nodeId: string, patch: Partial<AiBoardNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onDuplicateNode: (nodeId: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onUpdateGroupTitle: (groupId: string, title: string) => void;
  onToggleVoiceRecord: (node: AiBoardNode) => void;
  onNodeToMindmap: (node: AiBoardNode) => void;
  onAddLink: () => void;
  onAddVoice: () => void;
  onAddNote: () => void;
  onAddNoteToGroup?: (groupId: string) => void;
  onAddMedia: () => void;
  onAddGroup: () => void;
  onAddChatNode: () => void;
  onForkChat: (chatNodeId: string) => void;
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
    kind: 'video' | 'hook' | 'script' | 'carousel' | 'note';
    sourceUrl?: string;
    platform?: AiBoardNode['platform'];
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
    }
  ) => void | Promise<void>;
  onSendToCarouselStudio: (title: string, content: string) => void;
  onOpenRepurposeWithText: (title: string, content: string) => void;
  onCreateReadyPostFromChat?: (payload: ReadyProjectPayload, sourceChatNodeId: string) => void;
  onGeneratingStateChange: (chatNodeId: string, generating: boolean) => void;
  cameraGear?: string;
  copilotOpen?: boolean;
  onToggleCopilot?: () => void;
  embeddedAgentChat?: React.ReactNode;
  onOpenMobileLibrary?: () => void;
}

export const AiBoardMobileSegmentedBar: React.FC<{
  mobileTab: MobileBoardTab;
  onChangeMobileTab: (tab: MobileBoardTab) => void;
  sourceCount: number;
  wiredCount: number;
  copilotOpen?: boolean;
  onToggleCopilot?: () => void;
  useEmbeddedAgentTab?: boolean;
  onOpenMobileLibrary?: () => void;
}> = ({
  mobileTab,
  onChangeMobileTab,
  sourceCount,
  wiredCount,
  copilotOpen = false,
  onToggleCopilot,
  useEmbeddedAgentTab = false,
  onOpenMobileLibrary,
}) => {
  const { t } = useLanguage();
  return (
    <div
      data-testid="ai-board-mobile-tabs"
      className="md:hidden shrink-0 px-2.5 py-2 border-b border-[var(--ab-border)] flex items-center gap-1.5"
      style={{ backgroundColor: 'var(--ab-surface)' }}
    >
      {(
        [
          { id: 'canvas', label: t('board:mobileView.tabCanvas') },
          { id: 'sources', label: t('board:mobileView.tabSources', { count: sourceCount }) },
          {
            id: 'chat',
            label:
              wiredCount > 0
                ? t('board:mobileView.tabAiAgentCount', { count: wiredCount })
                : t('board:mobileView.tabAiAgent'),
          },
        ] as const
      ).map((tab) => {
        const active =
          !useEmbeddedAgentTab && tab.id === 'chat' && onToggleCopilot
            ? copilotOpen
            : mobileTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            data-testid={`ai-board-mobile-tab-${tab.id}`}
            onClick={() => {
              if (!useEmbeddedAgentTab && tab.id === 'chat' && onToggleCopilot) {
                onToggleCopilot();
                return;
              }
              onChangeMobileTab(tab.id);
            }}
            className={`flex-1 min-w-0 min-h-[44px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap truncate active:scale-[0.97] ${
              active
                ? 'border-[var(--ab-accent)] text-[#0B0E11]'
                : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
            }`}
            style={
              active
                ? { backgroundColor: 'var(--ab-accent)' }
                : { backgroundColor: 'var(--ab-surface-elevated)' }
            }
          >
            {tab.label}
          </button>
        );
      })}
      {onOpenMobileLibrary && (
        <button
          type="button"
          data-testid="ai-board-mobile-library-quick-btn"
          aria-label={t('board:mobileView.addFromLibrary')}
          title={t('board:mobileView.addFromLibraryFull')}
          onClick={onOpenMobileLibrary}
          className="shrink-0 min-h-[44px] min-w-[44px] px-2.5 rounded-xl border border-[#38bdf8]/45 bg-[#38bdf8]/12 text-[#38bdf8] hover:bg-[#38bdf8]/20 inline-flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer active:scale-[0.97]"
        >
          <Library className="w-4 h-4 shrink-0" />
        </button>
      )}
    </div>
  );
};

export const AiBoardMobileView: React.FC<AiBoardMobileViewProps> = ({
  board,
  brands,
  activeBrand,
  mobileTab,
  onChangeMobileTab,
  customPrompts = [],
  pinnedPromptIds = [],
  ultraEcoMode,
  pendingPrompt = null,
  onConsumePendingPrompt,
  recordingNodeId,
  recordingSeconds,
  transcribingNodeId,
  mindmapLoadingId,
  isIngestingMedia,
  isSourceWiredToPrimary,
  onToggleDirectWire,
  onUpdateNode,
  onDeleteNode,
  onDuplicateNode,
  onDeleteGroup,
  onUpdateGroupTitle,
  onToggleVoiceRecord,
  onNodeToMindmap,
  onAddLink,
  onAddVoice,
  onAddNote,
  onAddNoteToGroup,
  onAddMedia,
  onAddGroup,
  onAddChatNode,
  onForkChat,
  onSpawnOutputCard,
  onSpawnMindmap,
  onSaveToVault,
  onSendToScriptStudio,
  onSendToCarouselStudio,
  onOpenRepurposeWithText,
  onCreateReadyPostFromChat,
  onGeneratingStateChange,
  cameraGear,
  copilotOpen = false,
  onToggleCopilot,
  embeddedAgentChat,
  onOpenMobileLibrary,
}) => {
  useRequireNamespace('board');
  const { t } = useLanguage();
  const [playingNodeId, setPlayingNodeId] = useState<string | null>(null);
  const chatNodes = board.nodes.filter((n) => n.kind === 'chat');
  const primaryChat = chatNodes[0] || null;
  const sourceNodes = board.nodes.filter((n) => n.kind !== 'chat');

  const wiredCount =
    board.groups.filter((g) => isSourceWiredToPrimary(g.id, 'group')).length +
    sourceNodes.filter((n) => isSourceWiredToPrimary(n.id, 'node')).length;

  // Partition nodes by group membership
  const groupedNodeIds = new Set<string>();
  const groupBuckets: Array<{ group: AiBoardGroup; members: AiBoardNode[] }> = board.groups.map(
    (group) => {
      const ids = getGroupMemberNodeIds(group, board.nodes);
      ids.forEach((id) => groupedNodeIds.add(id));
      const members = sourceNodes.filter((n) => ids.includes(n.id));
      return { group, members };
    }
  );
  const ungroupedNodes = sourceNodes.filter((n) => !groupedNodeIds.has(n.id));

  const renderSourceCard = (node: AiBoardNode) => {
    const wired = isSourceWiredToPrimary(node.id, 'node');
    const isRecording = recordingNodeId === node.id;
    const isTranscribing = transcribingNodeId === node.id;
    const isMindmapping = mindmapLoadingId === node.id;

    return (
      <article
        key={node.id}
        data-testid={`ai-board-mobile-node-${node.id}`}
        className="rounded-2xl border border-[var(--ab-border)] overflow-hidden"
        style={{ backgroundColor: 'var(--ab-surface)' }}
      >
        {/* Header */}
        <div
          className="px-3.5 py-2.5 border-b border-[var(--ab-border)] flex items-center justify-between gap-2"
          style={{ backgroundColor: 'var(--ab-surface-elevated)' }}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: node.accentColor }}
            />
            <input
              aria-label={t('board:mobileView.cardTitle')}
              value={node.title}
              onChange={(e) => onUpdateNode(node.id, { title: e.target.value })}
              className="bg-transparent text-base sm:text-sm font-semibold text-[var(--ab-text)] focus:outline-none truncate flex-1 min-w-0"
            />
          </div>
          <span className="text-[11px] font-mono uppercase text-[var(--ab-muted)] shrink-0">
            {node.platform || node.kind}
          </span>
        </div>

        {/* Body */}
        <div className="p-3.5 space-y-2.5">
          {(() => {
            const nodeEmbed = node.sourceUrl
              ? resolveVideoEmbedInfo(node.sourceUrl, { autoplay: true })
              : null;
            const isPlayingCard =
              playingNodeId === node.id &&
              Boolean(nodeEmbed?.isEmbeddable && nodeEmbed.embedUrl);
            const previewSrc =
              node.imageDataUrl || node.thumbnailUrl || nodeEmbed?.thumbnailUrl || '';

            if (isPlayingCard && nodeEmbed?.embedUrl) {
              return (
                <div className="space-y-2">
                  <div className="w-full aspect-video rounded-xl overflow-hidden border border-[var(--ab-border)] bg-black">
                    <iframe
                      data-testid={`mobile-board-card-inline-player-${node.id}`}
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
                    className="min-h-[44px] px-3 py-1.5 rounded-xl border border-[var(--ab-border)] text-xs font-medium text-[var(--ab-text)] inline-flex items-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                  >
                    <Square className="w-3 h-3 fill-current" />{t('board:mobileView.stopVideo')}{' '}</button>
                </div>
              );
            }

            if (!previewSrc) return null;

            return (
              <div className="relative rounded-xl overflow-hidden border border-[var(--ab-border)]">
                <img
                  src={previewSrc}
                  alt={node.title}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="w-full max-h-48 object-cover"
                />
                {nodeEmbed?.isEmbeddable && (
                  <button
                    type="button"
                    data-testid={`mobile-board-card-play-btn-${node.id}`}
                    aria-label={t('board:auto.playInline', { v1: node.title })}
                    onClick={() => setPlayingNodeId(node.id)}
                    className="absolute bottom-2.5 right-2.5 min-h-[44px] px-3 py-1.5 rounded-xl bg-black/80 hover:bg-[var(--ab-accent)] text-white border border-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />{t('board:mobileView.playLive')}{' '}</button>
                )}
              </div>
            );
          })()}

          {node.sourceUrl && (
            <a
              href={node.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="block text-xs font-mono text-[var(--ab-accent)] truncate hover:underline"
            >
              {node.sourceUrl}
            </a>
          )}

          {node.kind === 'voice' && (
            <div
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--ab-border)]"
              style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
            >
              <button
                type="button"
                disabled={isTranscribing}
                onClick={() => onToggleVoiceRecord(node)}
                className={`inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  isRecording ? 'bg-red-500 text-white' : 'bg-[var(--ab-accent)] text-white'
                }`}
              >
                {isTranscribing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isRecording ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
                {isTranscribing
                  ? 'Transcribing...'
                  : isRecording
                    ? t('board:auto.stopS', { v1: recordingSeconds })
                    : t('board:auto.recordVoice')}
              </button>
              <span className="text-xs font-mono tabular-nums text-[var(--ab-muted)]">
                {node.durationSeconds ? `${node.durationSeconds}s clip` : t('board:contentStudio.ready')}
              </span>
            </div>
          )}

          <textarea
            aria-label={t('board:mobileView.cardContent')}
            value={node.content}
            onChange={(e) => onUpdateNode(node.id, { content: e.target.value })}
            rows={node.kind === 'output' ? 5 : 3}
            placeholder={t('board:mobileView.writeOrPasteContext')}
            className="w-full resize-y bg-[var(--ab-surface-subtle)] rounded-xl border border-[var(--ab-border)] px-3 py-2 text-base sm:text-xs leading-relaxed text-[var(--ab-text)] placeholder:text-[var(--ab-muted)] focus:outline-none focus:border-[var(--ab-accent)]"
          />

          {Array.isArray(node.highlights) && node.highlights.length > 0 && (
            <div className="space-y-1 text-xs text-[var(--ab-muted)]">
              {node.highlights.slice(0, 3).map((hl, i) => (
                <div key={i}>• {hl}</div>
              ))}
            </div>
          )}
        </div>

        {/* Touch-friendly Action Bar */}
        <div
          className="px-3 py-2 border-t border-[var(--ab-border)] flex flex-wrap items-center gap-1.5"
          style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
        >
          {primaryChat && (
            <button
              type="button"
              onClick={() => onToggleDirectWire(node.id, 'node', node.title)}
              className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                wired
                  ? 'border-[var(--ab-accent)] text-[var(--ab-accent)] bg-[var(--ab-accent-soft)]'
                  : 'border-[var(--ab-border)] text-[var(--ab-text)] bg-[var(--ab-surface)]'
              }`}
            >
              {wired ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {wired ? t('board:auto.wired') : t('board:auto.wire2')}
            </button>
          )}
          {(node.kind === 'link' ||
            node.kind === 'note' ||
            node.kind === 'voice' ||
            node.kind === 'file') && (
            <button
              type="button"
              disabled={isMindmapping || node.content.trim().length < 15}
              onClick={() => onNodeToMindmap(node)}
              className="min-h-[44px] px-3 py-1.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs font-medium text-[var(--ab-text)] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1.5"
            >
              {isMindmapping ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <GitBranch className="w-3.5 h-3.5" />
              )}{t('board:mobileView.mindmap')}{' '}</button>
          )}
          {node.kind === 'output' && (
            <>
              <button
                type="button"
                onClick={() => onSendToScriptStudio(node.title, node.content)}
                className="min-h-[44px] px-2.5 py-1.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs font-medium text-[var(--ab-text)] inline-flex items-center gap-1"
              >
                <Film className="w-3.5 h-3.5" />{' '}{t('board:mobileView.script')}{' '}</button>
              <button
                type="button"
                onClick={() => onSendToCarouselStudio(node.title, node.content)}
                className="min-h-[44px] px-2.5 py-1.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs font-medium text-[var(--ab-text)] inline-flex items-center gap-1"
              >
                <Layers className="w-3.5 h-3.5" />{' '}{t('board:mobileView.carousel')}{' '}</button>
              <button
                type="button"
                onClick={() => onOpenRepurposeWithText(node.title, node.content)}
                className="min-h-[44px] px-2.5 py-1.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs font-medium text-[var(--ab-text)] inline-flex items-center gap-1"
              >
                <Repeat2 className="w-3.5 h-3.5" />{' '}{t('board:mobileView.repurpose')}{' '}</button>
            </>
          )}
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              aria-label={t('board:auto.saveToVault', { v1: node.title })}
              onClick={() =>
                onSaveToVault({
                  title: node.title,
                  content: node.content,
                  kind:
                    node.kind === 'link'
                      ? 'video'
                      : node.kind === 'output'
                        ? 'script'
                        : 'note',
                  sourceUrl: node.sourceUrl,
                  platform: node.platform,
                })
              }
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]"
            >
              <BookmarkPlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label={t('board:auto.duplicate', { v1: node.title })}
              onClick={() => onDuplicateNode(node.id)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]"
            >
              <Copy className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label={t('board:auto.delete', { v1: node.title })}
              onClick={() => onDeleteNode(node.id)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-[var(--ab-muted)] hover:text-red-400"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div
      data-testid="ai-board-mobile-view"
      className="md:hidden flex-1 min-h-0 flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--ab-canvas-bg)', color: 'var(--ab-text)' }}
    >
      <AiBoardMobileSegmentedBar
        mobileTab={mobileTab}
        onChangeMobileTab={onChangeMobileTab}
        sourceCount={sourceNodes.length}
        wiredCount={wiredCount}
        copilotOpen={copilotOpen}
        onToggleCopilot={onToggleCopilot}
        useEmbeddedAgentTab={Boolean(embeddedAgentChat)}
        onOpenMobileLibrary={onOpenMobileLibrary}
      />

      {mobileTab === 'chat' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {embeddedAgentChat ? (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {embeddedAgentChat}
            </div>
          ) : (
            <>
              {/* 1-Tap Wired Context Strip */}
              {primaryChat && (board.groups.length > 0 || sourceNodes.length > 0) && (
            <div
              className="shrink-0 px-3 py-2 border-b border-[var(--ab-border)] flex items-center gap-1.5 overflow-x-auto"
              style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
            >
              <span className="text-[11px] font-mono uppercase text-[var(--ab-muted)] shrink-0 mr-0.5">{t('board:mobileView.wire')}{' '}</span>
              {board.groups.map((grp) => {
                const wired = isSourceWiredToPrimary(grp.id, 'group');
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => onToggleDirectWire(grp.id, 'group', grp.title)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer ${
                      wired
                        ? 'border-[var(--ab-accent)] text-[var(--ab-accent)] bg-[var(--ab-accent-soft)]'
                        : 'border-[var(--ab-border)] text-[var(--ab-muted)] bg-[var(--ab-surface)]'
                    }`}
                  >
                    {wired ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                    {grp.title}
                  </button>
                );
              })}
              {ungroupedNodes.map((n) => {
                const wired = isSourceWiredToPrimary(n.id, 'node');
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onToggleDirectWire(n.id, 'node', n.title)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer ${
                      wired
                        ? 'border-[var(--ab-accent)] text-[var(--ab-accent)] bg-[var(--ab-accent-soft)]'
                        : 'border-[var(--ab-border)] text-[var(--ab-muted)] bg-[var(--ab-surface)]'
                    }`}
                  >
                    {wired ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                    {n.title.slice(0, 22)}
                  </button>
                );
              })}
            </div>
          )}

          {primaryChat ? (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <AiBoardChatNode
                board={board}
                node={primaryChat}
                brands={brands}
                customPrompts={customPrompts}
                pinnedPromptIds={pinnedPromptIds}
                ultraEcoMode={ultraEcoMode}
                isWireTargetActive={false}
                mobileFullScreen
                suppressComposer={Boolean(copilotOpen)}
                onFocusCopilot={onToggleCopilot}
                pendingPrompt={pendingPrompt}
                onConsumePendingPrompt={onConsumePendingPrompt}
                onStartDrag={() => {}}
                onStartResize={() => {}}
                onCompleteWireToChat={() => {}}
                onUpdateNode={onUpdateNode}
                onDeleteNode={onDeleteNode}
                onForkChat={onForkChat}
                onSpawnOutputCard={onSpawnOutputCard}
                onSpawnMindmap={onSpawnMindmap}
                onSaveToVault={onSaveToVault}
                onSendToScriptStudio={onSendToScriptStudio}
                onSendToCarouselStudio={onSendToCarouselStudio}
                onOpenRepurposeWithText={onOpenRepurposeWithText}
                onCreateReadyPostFromChat={onCreateReadyPostFromChat}
                onGeneratingStateChange={onGeneratingStateChange}
                cameraGear={cameraGear}
              />
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
              <MessageSquare className="w-8 h-8 text-[var(--ab-accent)]" />
              <div className="text-base font-semibold">{t('board:mobileView.noAiChatOnThisBoard')}</div>
              <p className="text-xs text-[var(--ab-muted)] max-w-xs">{t('board:mobileView.addAnAiChatNodeWired')}{' '}{activeBrand.name}{' '}{t('board:mobileView.voiceDnaAndYourBoardSources')}{' '}</p>
              <button
                type="button"
                onClick={onAddChatNode}
                className="min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
                style={{ backgroundColor: 'var(--ab-accent)' }}
              >
                <MessageSquarePlus className="w-4 h-4" />{t('board:mobileView.add')}{' '}{activeBrand.name}{' '}{t('board:mobileView.aiChat')}{' '}</button>
            </div>
          )}
            </>
          )}
        </div>
      )}

      {mobileTab === 'sources' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4">
            {onOpenMobileLibrary && (
              <button
                type="button"
                data-testid="ai-board-mobile-add-library-btn"
                onClick={onOpenMobileLibrary}
                className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-white/[0.14] bg-[#191a1f] hover:border-white/[0.26] text-[#f7f8f8] text-xs font-semibold flex flex-col items-start gap-0.5 cursor-pointer transition-colors text-left"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Library className="w-4 h-4 shrink-0 text-[#d0d6e0]" />
                  <span>{t('board:mobileView.addFromLibrary')}</span>
                </span>
                <span className="pl-6 text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">
                  {t('board:mobileView.vaultNotesScriptsTemplates')}
                </span>
              </button>
            )}

            {isIngestingMedia && (
              <div
                className="rounded-xl border border-white/[0.16] px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium bg-[#191a1f] text-[#f7f8f8]"
              >
                <Loader2 className="w-4 h-4 animate-spin text-[#f7f8f8] shrink-0" />{t('board:mobileView.geminiIsAnalyzingYourUploadedFile')}{' '}</div>
            )}

            {/* Groups + Member Cards */}
            {groupBuckets.map(({ group, members }) => {
              const wired = isSourceWiredToPrimary(group.id, 'group');
              const safeBorder = sanitizeObsidianBoardAccentColor(group.accentColor);
              return (
                <section
                  key={group.id}
                  className="rounded-2xl border border-dashed p-3 space-y-3 bg-[#111215]"
                  style={{
                    borderColor: safeBorder === '#2A2D35' ? '#2A2D35' : `${safeBorder}70`,
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <div className="min-w-[180px] flex-1">
                      <input
                        aria-label={t('board:mobileView.groupTitle')}
                        value={group.title}
                        onChange={(e) => onUpdateGroupTitle(group.id, e.target.value)}
                        className="bg-transparent text-sm font-bold text-[#f7f8f8] focus:outline-none w-full"
                      />
                      <div className="text-[11px] font-mono text-[#8a8f98]">
                        {t('board:mobileView.cardsCount', { count: members.length })} ·{' '}
                        {wired ? t('board:auto.wiredToChat') : t('board:auto.notWired')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onAddNoteToGroup && (
                        <button
                          type="button"
                          onClick={() => onAddNoteToGroup(group.id)}
                          className="min-h-[44px] px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-white/[0.12] bg-[#191a1f] text-[#f7f8f8] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#d0d6e0]" />{' '}{t('board:mobileView.note')}{' '}</button>
                      )}
                      {primaryChat && (
                        <button
                          type="button"
                          onClick={() => onToggleDirectWire(group.id, 'group', group.title)}
                          className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                            wired
                              ? 'border-[var(--ab-accent)] text-[var(--ab-accent)] bg-[var(--ab-accent-soft)]'
                              : 'border-[var(--ab-border)] text-[var(--ab-text)] bg-[var(--ab-surface)]'
                          }`}
                        >
                          {wired ? t('board:auto.wired') : t('board:auto.wire')}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={t('board:auto.deleteGroup', { v1: group.title })}
                        onClick={() => onDeleteGroup(group.id)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-[var(--ab-muted)] hover:text-red-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {members.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-white/[0.1] bg-white/[0.02] p-3 flex flex-col items-center text-center gap-2">
                      {onAddNoteToGroup && (
                        <button
                          type="button"
                          onClick={() => onAddNoteToGroup(group.id)}
                          className="min-h-[44px] px-3 py-1.5 rounded-xl border border-[#38bdf8]/45 bg-[#38bdf8]/10 text-xs font-medium text-[#E9EEF2] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />{' '}{t('board:mobileView.addNote')}{' '}</button>
                      )}
                      <span className="text-[11px] text-[var(--ab-muted)]">{t('board:mobileView.orAddALinkVoiceSpark')}{' '}</span>
                    </div>
                  ) : (
                    <div className="space-y-3">{members.map(renderSourceCard)}</div>
                  )}
                </section>
              );
            })}

            {/* Ungrouped & Output Cards */}
            {ungroupedNodes.length > 0 && (
              <section className="space-y-3">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--ab-muted)] px-1">{t('board:mobileView.boardCardsOutputs')}{ungroupedNodes.length})
                </div>
                {ungroupedNodes.map(renderSourceCard)}
              </section>
            )}

            {sourceNodes.length === 0 && board.groups.length === 0 && (
              <div className="rounded-2xl border border-dashed border-[var(--ab-border)] p-6 text-center text-xs text-[var(--ab-muted)]">{t('board:mobileView.addAVideoLinkVoiceBrainstorm')}{' '}{activeBrand.name}{' '}{t('board:mobileView.aiChat2')}{' '}</div>
            )}
          </div>

          {/* Thumb-Zone Mobile Quick-Add Bar */}
          <div
            data-testid="ai-board-mobile-add-bar"
            className="shrink-0 px-2.5 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-[var(--ab-border)] flex items-center gap-1.5 overflow-x-auto"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            {onOpenMobileLibrary && (
              <button
                type="button"
                data-testid="ai-board-mobile-add-bar-library-btn"
                onClick={onOpenMobileLibrary}
                className="min-h-[44px] px-3 py-2 rounded-xl border border-[#38bdf8]/45 bg-[#38bdf8]/12 text-xs font-semibold text-[#38bdf8] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Library className="w-4 h-4 shrink-0" />{' '}{t('board:mobileView.library')}{' '}</button>
            )}
            <button
              type="button"
              onClick={onAddLink}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-elevated)] text-xs font-semibold text-[var(--ab-text)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Link2 className="w-4 h-4 text-[var(--ab-accent)]" /> Link
            </button>
            <button
              type="button"
              onClick={onAddVoice}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-elevated)] text-xs font-semibold text-[var(--ab-text)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mic className="w-4 h-4 text-teal-400" />{' '}{t('board:mobileView.voice')}{' '}</button>
            <button
              type="button"
              data-testid="ai-board-mobile-add-note-btn"
              onClick={onAddNote}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-elevated)] text-xs font-semibold text-[var(--ab-text)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <StickyNote className="w-4 h-4 text-purple-400" />{' '}{t('board:mobileView.note')}{' '}</button>
            <button
              type="button"
              onClick={onAddMedia}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-elevated)] text-xs font-semibold text-[var(--ab-text)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-emerald-400" />{' '}{t('board:mobileView.pdfMedia')}{' '}</button>
            <button
              type="button"
              onClick={onAddGroup}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-elevated)] text-xs font-semibold text-[var(--ab-text)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderPlus className="w-4 h-4 text-sky-400" />{' '}{t('board:mobileView.group')}{' '}</button>
          </div>
        </div>
      )}
    </div>
  );
};
