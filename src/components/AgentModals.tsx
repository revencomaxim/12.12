import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  Code2,
  Copy,
  ExternalLink,
  Flame,
  FolderOpen,
  Key,
  Layers,
  Link2,
  MessageSquare,
  Play,
  Plus,
  Search,
  Share2,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { TEMPLATE_CATEGORIES } from '../data/aiBoardTemplates';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { ObsidianSelect } from './ObsidianSelect';
import type {
  AiBoard,
  BoardTemplate,
  BoardThemeMode,
  BoardWorkspaceSection,
  MomentumTaskProgress,
  TemplateCategory,
} from '../types/aiBoard';
import { globalSearchWorkspace } from '../utils/aiBoardUtils';
import { aiFetch } from '../utils/aiClientUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

/* 1. Board Share & Publish as Template Modal (Free-account-free public share links!) */
interface AgentShareModalProps {
  open: boolean;
  onClose: () => void;
  board: AiBoard;
  onUpdateShareMode: (mode: 'private' | 'public-view' | 'public-comment') => void;
  onPublishTemplate: (payload: {
    title: string;
    category: TemplateCategory;
    tags: string[];
    description: string;
    isOfficial: boolean;
  }) => void;
  onNotify: (msg: string) => void;
  theme: BoardThemeMode;
}

export const AgentShareModal: React.FC<AgentShareModalProps> = ({
  open,
  onClose,
  board,
  onUpdateShareMode,
  onPublishTemplate,
  onNotify,
  theme,
}) => {
  useRequireNamespace('board');
  const { t: tUi } = useLanguage();
  const isLight = theme === 'light';
  const [tab, setTab] = useState<'share' | 'template'>('share');
  const [tplTitle, setTplTitle] = useState(board.title || 'My Agent Workflow');
  const [tplCategory, setTplCategory] = useState<TemplateCategory>('Creator Signature');
  const [tplTags, setTplTags] = useState('Viral, Agent, Workflow');
  const [tplDesc, setTplDesc] = useState(
    board.description || 'Reusable visual research + AI scripting workflow.'
  );
  const [copiedLink, setCopiedLink] = useState(false);

  if (!open) return null;

  const shareMode = board.shareMode || 'private';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://youtumax.app';
  const shareSlug = board.shareSlug || board.id;
  const publicUrl = `${origin}/?board=${encodeURIComponent(shareSlug)}&share=${shareMode}`;

  const copyShareUrl = async () => {
    if (shareMode === 'private') {
      onUpdateShareMode('public-view');
    }
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopiedLink(true);
      onNotify('Public guest link copied (no paid account required for viewers).');
      setTimeout(() => setCopiedLink(false), 1600);
    } catch {
      onNotify('Share settings updated.');
    }
  };

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="agent-share-modal" onForceClose={onClose} lockScroll>
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/70 backdrop-blur-sm p-4`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border shadow-2xl ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-[#0B1115] border-[#1E2C36] text-slate-100'
        }`}
      >
        <div
          className={`flex items-center justify-between px-5 py-3.5 border-b ${
            isLight ? 'border-slate-200 bg-slate-50' : 'border-[#1B2832] bg-[#0F171D]'
          }`}
        >
          <div className="flex items-center gap-2">
            <Share2 size={16} className="text-violet-400" />
            <h3 className="text-sm font-bold">{tUi('board:agentModals.sharePublishBoard')}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tUi('board:agentModals.closeShareModal')}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800/30"
          >
            <X size={16} />
          </button>
        </div>

        <div className={`flex border-b px-5 ${isLight ? 'border-slate-200' : 'border-[#1B2832]'}`}>
          <button
            type="button"
            onClick={() => setTab('share')}
            className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'share'
                ? 'border-violet-400 text-violet-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >{tUi('board:agentModals.shareAccess')}{' '}</button>
          <button
            type="button"
            onClick={() => setTab('template')}
            className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'template'
                ? 'border-violet-400 text-violet-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >{tUi('board:agentModals.publishAsTemplate')}{' '}</button>
        </div>

        {tab === 'share' ? (
          <div className="p-5 space-y-4">
            <p className={`text-xs ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>{tUi('board:agentModals.anyoneOpeningYourPublicGuestLink')}{' '}</p>

            <div className="space-y-2">
              {(
                [
                  ['private', 'Private Workspace Only', 'Only visible inside your synced workspace session'],
                  ['public-view', 'Public View-Only Link', 'Open read-only guest link for clients & collaborators'],
                  ['public-comment', 'Public Review + Feedback', 'Guests can view cards and copy prompts freely'],
                ] as const
              ).map(([modeVal, heading, sub]) => (
                <button
                  key={modeVal}
                  type="button"
                  onClick={() => onUpdateShareMode(modeVal)}
                  className={`w-full text-left rounded-xl border p-3 transition-colors flex items-center justify-between gap-3 ${
                    shareMode === modeVal
                      ? isLight
                        ? 'border-violet-400 bg-violet-100'
                        : 'border-violet-500/60 bg-violet-500/10'
                      : isLight
                        ? 'border-slate-200 hover:bg-slate-50'
                        : 'border-[#1E2C36] hover:bg-[#101920]'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold">{heading}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>
                  </div>
                  {shareMode === modeVal && <Check size={16} className="text-violet-400 shrink-0" />}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                readOnly
                value={publicUrl}
                className={`flex-1 rounded-lg border px-3 py-2 text-xs font-mono ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-700'
                    : 'bg-[#070B0E] border-[#22323D] text-slate-300'
                }`}
              />
              <button
                type="button"
                onClick={copyShareUrl}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-slate-950 text-xs font-bold shrink-0"
              >
                {copiedLink ? <Check size={13} /> : <Link2 size={13} />}
                {copiedLink ? tUi('board:auto.copied') : tUi('board:auto.copyPublicLink')}
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">{tUi('board:agentModals.templateName')}{' '}</label>
              <input
                type="text"
                value={tplTitle}
                onChange={(e) => setTplTitle(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                  isLight
                    ? 'bg-white border-slate-200 text-slate-900'
                    : 'bg-[#070B0E] border-[#22323D] text-slate-100'
                }`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">{tUi('board:agentModals.category')}{' '}</label>
                <ObsidianSelect
                  size="sm"
                  ariaLabel={tUi('board:ariaLabels.templateCategory')}
                  value={tplCategory}
                  onChange={(val) => setTplCategory(val as TemplateCategory)}
                  options={TEMPLATE_CATEGORIES.map((c) => ({
                    value: c,
                    label: c,
                  }))}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">{tUi('board:agentModals.tagsCommaSeparated')}{' '}</label>
                <input
                  type="text"
                  value={tplTags}
                  onChange={(e) => setTplTags(e.target.value)}
                  className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                    isLight
                      ? 'bg-white border-slate-200 text-slate-900'
                      : 'bg-[#070B0E] border-[#22323D] text-slate-100'
                  }`}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">{tUi('board:agentModals.description')}{' '}</label>
              <textarea
                rows={3}
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                  isLight
                    ? 'bg-white border-slate-200 text-slate-900'
                    : 'bg-[#070B0E] border-[#22323D] text-slate-100'
                }`}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                onPublishTemplate({
                  title: tplTitle.trim() || board.title,
                  category: tplCategory,
                  tags: tplTags
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean),
                  description: tplDesc.trim(),
                  isOfficial: false,
                });
                onClose();
              }}
              className="w-full py-2.5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-slate-950 text-xs font-bold transition-colors"
            >{tUi('board:agentModals.publishTemplateToGallery')}{' '}</button>
          </div>
        )}
      </div>
    </div>
    </OverlayPortal>
  );
};

/* 2. Open In External AI + MCP Connector + Workspace API Key Manager + Live API Test Workbench */
interface AgentDeveloperModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'open-in' | 'mcp' | 'keys' | 'tester';
  board: AiBoard;
  chatNodeId?: string;
  markdownContext: string;
  onNotify: (msg: string) => void;
  theme: BoardThemeMode;
}

export const AgentDeveloperModal: React.FC<AgentDeveloperModalProps> = ({
  open,
  onClose,
  initialTab = 'open-in',
  board,
  chatNodeId,
  markdownContext,
  onNotify,
  theme,
}) => {
  const { t } = useLanguage();
  const isLight = theme === 'light';
  const [tab, setTab] = useState<'open-in' | 'mcp' | 'keys' | 'tester'>(initialTab);
  const [mcpClient, setMcpClient] = useState<'claude' | 'chatgpt' | 'gemini' | 'claude-code'>('claude-code');
  const [keys, setKeys] = useState<Array<{ id: string; name: string; prefix: string; createdAt: string }>>([]);
  const [newKeyName, setNewKeyName] = useState('');
  const [revealedToken, setRevealedToken] = useState('');
  const [loadedKeys, setLoadedKeys] = useState(false);

  const [testPrompt, setTestPrompt] = useState(
    `Draft 3 scroll-stopping hooks for "${board.title}" using my wired Brand Voice.`
  );
  const [soundMoreHuman, setSoundMoreHuman] = useState(true);
  const [reasoningDepth, setReasoningDepth] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('LOW');
  const [testRunning, setTestRunning] = useState(false);
  const [testOutput, setTestOutput] = useState<string>('');
  const [testMeta, setTestMeta] = useState<string>('');

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const mcpUrl = `${origin}/api/agent/mcp`;

  const loadConfig = async () => {
    try {
      const r = await aiFetch('/api/agent/mcp-config');
      const d = await r.json().catch(() => ({}));
      if (r.ok && Array.isArray(d.keys)) setKeys(d.keys);
      setLoadedKeys(true);
    } catch {
      setLoadedKeys(true);
    }
  };

  if (open && !loadedKeys) {
    void loadConfig();
  }

  if (!open) return null;

  const copyPrompt = async (label: string, extraPrefix = '') => {
    const payload = `${extraPrefix}${markdownContext}`;
    try {
      await navigator.clipboard.writeText(payload);
      onNotify(`${label} copied (${payload.length} chars) — paste into ${label}.`);
    } catch {
      onNotify(`Prepared prompt context for ${label}.`);
    }
  };

  const createApiKey = async () => {
    try {
      const r = await aiFetch('/api/agent/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newKeyName.trim() || 'Workspace Agent Key' }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        onNotify(d.error || 'Sign in with your account to generate workspace API keys.');
        return;
      }
      if (d.id) {
        setKeys((prev) => [d, ...prev]);
        setRevealedToken(d.tokenOnce || '');
        setNewKeyName('');
        onNotify('Workspace Agent API key generated.');
      }
    } catch {
      onNotify('Failed to generate API key.');
    }
  };

  const deleteApiKey = async (id: string) => {
    try {
      const r = await aiFetch(`/api/agent/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (r.ok) {
        setKeys((prev) => prev.filter((k) => k.id !== id));
      }
    } catch {
      // ignore
    }
  };

  const runLiveApiTest = async () => {
    setTestRunning(true);
    try {
      const r = await aiFetch('/api/agent/api-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: testPrompt,
          boardId: board.id,
          chatNodeId: chatNodeId || 'node-chat-main',
          reasoningLevel: reasoningDepth,
          soundMoreHuman,
        }),
      });
      const d = await r.json().catch(() => ({}));
      setTestOutput(d.output || d.error || 'No response');
      setTestMeta(
        `${d.status || r.status || 200} · ${d.latencyMs || 0}ms`
      );
    } catch (e) {
      setTestOutput(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setTestRunning(false);
    }
  };

  const curlSnippet = `curl -X POST "${origin}/api/agent/api-test" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${revealedToken || 'YOUR_MR_AGENT_KEY'}" \\
  -d '${JSON.stringify({
    boardId: board.id,
    chatNodeId: chatNodeId || 'node-chat-main',
    reasoningLevel: reasoningDepth,
    soundMoreHuman,
    prompt: testPrompt.slice(0, 120),
  })}'`;

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="agent-developer-modal" onForceClose={onClose} lockScroll>
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/70 backdrop-blur-sm p-4`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[88dvh] ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-[#0B1115] border-[#1E2C36] text-slate-100'
        }`}
      >
        <div
          className={`flex items-center justify-between px-5 py-3.5 border-b ${
            isLight ? 'border-slate-200 bg-slate-50' : 'border-[#1B2832] bg-[#0F171D]'
          }`}
        >
          <div className="flex items-center gap-2">
            <Terminal size={16} className="text-cyan-400" />
            <div>
              <h3 className="text-sm font-bold">{t('board:agentModals.openInAiMcpApiWorkbench')}</h3>
              <p className="text-[11px] text-slate-400">{t('board:agentModals.workspaceApiExecutionLiveWorkspaceKey')}{' '}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('board:agentModals.closeDeveloperWorkbench')}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800/30"
          >
            <X size={16} />
          </button>
        </div>

        <div className={`flex flex-wrap border-b px-5 gap-1 ${isLight ? 'border-slate-200' : 'border-[#1B2832]'}`}>
          {(
            [
              ['open-in', 'Open in AI'],
              ['mcp', 'MCP Connector'],
              ['keys', 'Key Manager'],
              ['tester', 'Test API Live'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                tab === id
                  ? 'border-cyan-400 text-cyan-400'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {tab === 'open-in' && (
            <div className="space-y-3">
              <p className={`text-xs ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>{t('board:agentModals.exportThisEntireBoardSWired')}{' '}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[
                  { label: 'Copy Full Board Context Prompt', action: () => copyPrompt('Full Prompt') },
                  {
                    label: 'Prepare & Copy for Claude',
                    action: () =>
                      copyPrompt('Claude', 'Act as my senior creative strategist for the board context below:\n\n'),
                  },
                  {
                    label: 'Prepare & Copy for ChatGPT',
                    action: () => copyPrompt('ChatGPT', 'Use this YouTuMax Agent board context:\n\n'),
                  },
                  {
                    label: 'Prepare & Copy for Grok / Cursor',
                    action: () => copyPrompt('Grok / Cursor', 'Reference context from YouTuMax Agent:\n\n'),
                  },
                ].map((btn) => (
                  <button
                    key={btn.label}
                    type="button"
                    onClick={btn.action}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                      isLight
                        ? 'border-slate-200 hover:bg-slate-50 text-slate-800'
                        : 'border-[#1E2C36] bg-[#0F171D] hover:border-cyan-500/40 text-slate-100'
                    }`}
                  >
                    <span>{btn.label}</span>
                    <Copy size={13} className="text-cyan-400" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'mcp' && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['claude-code', 'Claude Code CLI'],
                    ['claude', 'Claude Desktop'],
                    ['chatgpt', 'ChatGPT Developer Mode'],
                    ['gemini', 'Gemini Custom Apps'],
                  ] as const
                ).map(([cid, label]) => (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => setMcpClient(cid)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                      mcpClient === cid
                        ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                        : isLight
                          ? 'border-slate-200 text-slate-600'
                          : 'border-[#1E2C36] text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div
                className={`rounded-xl border p-3.5 text-xs font-mono leading-relaxed ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-800'
                    : 'bg-[#070B0E] border-[#22323D] text-cyan-200'
                }`}
              >
                {mcpClient === 'claude-code' && (
                  <code>{`claude mcp add --transport http mr-agent ${mcpUrl} --header "Authorization: Bearer ${revealedToken || 'YOUR_MR_AGENT_KEY'}"`}</code>
                )}
                {mcpClient === 'claude' && (
                  <span>{t('board:agentModals.customConnectorUrl')}{' '}{mcpUrl}{' '}{t('board:agentModals.domainsDiscoverVaultBoardBoardChat')}</span>
                )}
                {mcpClient === 'chatgpt' && (
                  <span>{t('board:agentModals.chatgptDeveloperModeConnector')}{' '}{mcpUrl}</span>
                )}
                {mcpClient === 'gemini' && (
                  <span>{t('board:agentModals.geminiConnectedAppsCustomAppEndpoint')}{' '}{mcpUrl}</span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">{t('board:agentModals.exposedDomainsDiscoverVaultBoardBoard')}{' '}</p>
            </div>
          )}

          {tab === 'keys' && (
            <div className="space-y-3.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder={t('board:agentModals.keyLabelEGN8nProduction')}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                    isLight
                      ? 'bg-white border-slate-200 text-slate-900'
                      : 'bg-[#070B0E] border-[#22323D] text-slate-100'
                  }`}
                />
                <button
                  type="button"
                  onClick={createApiKey}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold shrink-0"
                >
                  <Plus size={13} />{' '}{t('board:agentModals.generateKey')}{' '}</button>
              </div>

              {revealedToken && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs space-y-1">
                  <div className="font-bold text-emerald-300">{t('board:agentModals.copyYourWorkspaceAgentTokenNow')}</div>
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] break-all">
                    <span>{revealedToken}</span>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(revealedToken)}
                      className="px-2 py-1 rounded bg-emerald-500 text-slate-950 font-bold shrink-0"
                    >{t('board:agentModals.copy')}{' '}</button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {keys.length === 0 ? (
                  <div className="text-xs text-slate-400 py-3">{t('board:agentModals.noWorkspaceAgentApiTokensGenerated')}{' '}</div>
                ) : (
                  keys.map((k) => (
                    <div
                      key={k.id}
                      className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs ${
                        isLight ? 'border-slate-200 bg-slate-50' : 'border-[#1E2C36] bg-[#0F171D]'
                      }`}
                    >
                      <div>
                        <div className="font-semibold flex items-center gap-1.5">
                          <Key size={12} className="text-cyan-400" />
                          {k.name}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">{k.prefix}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteApiKey(k.id)}
                        className="text-xs text-rose-400 hover:text-rose-300 p-1.5"
                        aria-label={t('board:auto.revoke', { v1: k.name })}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'tester' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-emerald-400 font-mono">{t('board:agentModals.postApiAgentApiTest')}</span>
                <span className="text-slate-400">{t('board:agentModals.liveWorkspaceTest')}</span>
                <div className="ml-auto flex items-center gap-1.5">
                  {(['LOW', 'MEDIUM', 'HIGH'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setReasoningDepth(lvl)}
                      className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                        reasoningDepth === lvl
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                          : 'border-slate-700 text-slate-400'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                rows={3}
                value={testPrompt}
                onChange={(e) => setTestPrompt(e.target.value)}
                className={`w-full rounded-xl border p-3 text-xs focus:outline-none ${
                  isLight
                    ? 'bg-white border-slate-200 text-slate-900'
                    : 'bg-[#070B0E] border-[#22323D] text-slate-100'
                }`}
              />

              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={soundMoreHuman}
                    onChange={(e) => setSoundMoreHuman(e.target.checked)}
                  />{t('board:agentModals.soundMoreHumanMode')}{' '}</label>
                <button
                  type="button"
                  disabled={testRunning}
                  onClick={runLiveApiTest}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-bold"
                >
                  <Play size={13} /> {testRunning ? t('board:auto.running') : t('board:auto.runLiveTest')}
                </button>
              </div>

              {testOutput && (
                <div
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#070B0E] border-[#1E2C36]'
                  }`}
                >
                  <div className="text-[11px] font-mono text-emerald-400">{testMeta}</div>
                  <div className="whitespace-pre-wrap leading-relaxed">{testOutput}</div>
                </div>
              )}

              <div className="pt-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                  <span className="inline-flex items-center gap-1">
                    <Code2 size={12} />{' '}{t('board:agentModals.curlN8nMakeRequestSnippet')}{' '}</span>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(curlSnippet)}
                    className="text-cyan-400 hover:underline"
                  >{t('board:agentModals.copyCurl')}{' '}</button>
                </div>
                <pre
                  className={`rounded-xl border p-2.5 text-[11px] overflow-x-auto ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#070B0E] border-[#1E2C36] text-slate-300'
                  }`}
                >
                  {curlSnippet}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};

/* 3. Starter Rewards & Momentum 11-Task Checklist Modal */
interface AgentMomentumModalProps {
  open: boolean;
  onClose: () => void;
  tasks: MomentumTaskProgress[];
  completedCount: number;
  totalCount: number;
  streakDays: number;
  onJumpSection: (section: BoardWorkspaceSection) => void;
  theme: BoardThemeMode;
}

export const AgentMomentumModal: React.FC<AgentMomentumModalProps> = ({
  open,
  onClose,
  tasks,
  completedCount,
  totalCount,
  streakDays,
  onJumpSection,
  theme,
}) => {
  const { t } = useLanguage();
  const isLight = theme === 'light';
  if (!open) return null;

  const pct = Math.round((completedCount / Math.max(1, totalCount)) * 100);

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="agent-momentum-modal" onForceClose={onClose} lockScroll>
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/70 backdrop-blur-sm p-4`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md max-h-[90dvh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-[#0B1115] border-[#1E2C36] text-slate-100'
        }`}
      >
        <div
          className={`flex items-center justify-between px-5 py-4 border-b ${
            isLight ? 'border-slate-200 bg-slate-50' : 'border-[#1B2832] bg-[#0F171D]'
          }`}
        >
          <div className="flex items-center gap-2">
            <Flame size={17} className="text-violet-400" />
            <div>
              <h3 className="text-sm font-bold tabular-nums">{t('board:agentModals.yourAgentMomentum')}{' '}{completedCount}/{totalCount}
              </h3>
              <p className="text-[11px] text-slate-400 tabular-nums">
                {streakDays}{' '}{t('board:agentModals.creationStreakMilestonesUnlocked')}{' '}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('board:agentModals.closeMomentumChecklist')}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800/30"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-violet-500 to-emerald-400 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="space-y-1.5 max-h-[58dvh] overflow-y-auto pr-1">
            {tasks.map((task) => (
              <div
                key={task.id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                  task.completed
                    ? isLight
                      ? 'border-emerald-200 bg-emerald-50/60'
                      : 'border-emerald-500/30 bg-emerald-500/10'
                    : isLight
                      ? 'border-slate-200 bg-white'
                      : 'border-[#1B2832] bg-[#0F171D]/60'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {task.completed ? (
                    <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                  ) : (
                    <Circle size={15} className="text-slate-500 shrink-0" />
                  )}
                  <span
                    className={`truncate ${
                      task.completed
                        ? 'line-through text-slate-400'
                        : isLight
                          ? 'text-slate-800 font-medium'
                          : 'text-slate-200 font-medium'
                    }`}
                  >
                    {task.label}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-violet-400 font-semibold">{task.rewardLabel}</span>
                  {!task.completed && task.actionSection && (
                    <button
                      type="button"
                      onClick={() => {
                        onJumpSection(task.actionSection!);
                        onClose();
                      }}
                      className="text-[11px] font-bold text-cyan-400 hover:underline inline-flex items-center gap-0.5"
                    >{t('board:agentModals.go')}{' '}<ExternalLink size={10} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};

/* 4. Global Quick Switcher & Cross-Board Full-Text Search (Cmd/Ctrl + K) */
interface AgentQuickSwitcherModalProps {
  open: boolean;
  onClose: () => void;
  boards: AiBoard[];
  onSelectBoard: (boardId: string, focusNodeId?: string) => void;
  onCreateNewBoard: () => void;
  onLaunchFiveStepSystem: () => void;
  onNavigateSection: (sec: BoardWorkspaceSection) => void;
  theme: BoardThemeMode;
}

export const AgentQuickSwitcherModal: React.FC<AgentQuickSwitcherModalProps> = ({
  open,
  onClose,
  boards,
  onSelectBoard,
  onCreateNewBoard,
  onLaunchFiveStepSystem,
  onNavigateSection,
  theme,
}) => {
  const { t } = useLanguage();
  const isLight = theme === 'light';
  const [query, setQuery] = useState('');

  const results = useMemo(() => globalSearchWorkspace(boards, query), [boards, query]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="agent-quick-switcher-modal" onForceClose={onClose} lockScroll>
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-start justify-center pt-10 sm:pt-16 bg-black/70 backdrop-blur-sm p-4`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('board:agentModals.quickBoardSwitcher')}
        data-testid="agent-quick-switcher-modal"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-[#0B1115] border-[#1E2C36] text-slate-100'
        }`}
      >
        <div
          className={`flex items-center gap-2.5 px-4 py-3 border-b ${
            isLight ? 'border-slate-200' : 'border-[#1B2832]'
          }`}
        >
          <Search size={16} className="text-violet-400 shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('board:agentModals.searchAcrossAllBoardsCardsTranscripts')}
            className="flex-1 bg-transparent text-base sm:text-sm focus:outline-none"
          />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded border border-slate-600 text-slate-400">{t('board:agentModals.esc')}{' '}</kbd>
        </div>

        <div className="max-h-[65dvh] overflow-y-auto p-3 space-y-3">
          {/* Quick Actions */}
          <div>
            <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">{t('board:agentModals.actions')}{' '}</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onCreateNewBoard();
                  onClose();
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-left ${
                  isLight ? 'hover:bg-slate-100' : 'hover:bg-[#131F28]'
                }`}
              >
                <Plus size={14} className="text-violet-400" />{' '}{t('board:agentModals.newBoard')}{' '}</button>
              <button
                type="button"
                onClick={() => {
                  onLaunchFiveStepSystem();
                  onClose();
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-left ${
                  isLight ? 'hover:bg-slate-100' : 'hover:bg-[#131F28]'
                }`}
              >
                <Sparkles size={14} className="text-cyan-400" />{' '}{t('board:agentModals.n5StepAgentSystem')}{' '}</button>
              <button
                type="button"
                onClick={() => {
                  onNavigateSection('boards');
                  onClose();
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-left ${
                  isLight ? 'hover:bg-slate-100' : 'hover:bg-[#131F28]'
                }`}
              >
                <FolderOpen size={14} className="text-indigo-400" />{' '}{t('board:agentModals.allBoards')}{' '}</button>
            </div>
          </div>

          {/* Matching Boards */}
          <div>
            <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 tabular-nums">{t('board:agentModals.boards')}{results.boards.length})
            </div>
            <div className="space-y-1">
              {results.boards.slice(0, 6).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    onSelectBoard(b.id);
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-left ${
                    isLight ? 'hover:bg-slate-100' : 'hover:bg-[#131F28]'
                  }`}
                >
                  <span className="font-semibold truncate">{b.title}</span>
                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                    {b.nodes.length}{' '}{t('board:agentModals.nodes')}{' '}{b.groups.length}{' '}{t('board:agentModals.groups')}{' '}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Full-Text Node / Transcript Matches */}
          {results.nodeMatches.length > 0 && (
            <div>
              <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-cyan-400 tabular-nums">{t('board:agentModals.cardsTranscripts')}{results.nodeMatches.length})
              </div>
              <div className="space-y-1">
                {results.nodeMatches.slice(0, 8).map((hit) => (
                  <button
                    key={`${hit.boardId}-${hit.node.id}`}
                    type="button"
                    onClick={() => {
                      onSelectBoard(hit.boardId, hit.node.id);
                      onClose();
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs ${
                      isLight ? 'hover:bg-slate-100' : 'hover:bg-[#131F28]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold flex items-center gap-1.5 truncate">
                        <Layers size={12} className="text-cyan-400 shrink-0" />
                        {hit.node.title}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">{hit.boardTitle}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">{hit.snippet}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Chat Transcript Matches */}
          {results.chatMatches.length > 0 && (
            <div>
              <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-indigo-400 tabular-nums">{t('board:agentModals.aiChatMessages')}{results.chatMatches.length})
              </div>
              <div className="space-y-1">
                {results.chatMatches.slice(0, 8).map((hit) => (
                  <button
                    key={`${hit.boardId}-${hit.messageId}`}
                    type="button"
                    onClick={() => {
                      onSelectBoard(hit.boardId, hit.chatNodeId);
                      onClose();
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs ${
                      isLight ? 'hover:bg-slate-100' : 'hover:bg-[#131F28]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold flex items-center gap-1.5 truncate">
                        <MessageSquare size={12} className="text-indigo-400 shrink-0" />
                        {hit.chatTitle}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">{hit.boardTitle}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">{hit.snippet}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};
