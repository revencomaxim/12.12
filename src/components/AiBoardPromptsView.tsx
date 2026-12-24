import React, { useMemo, useState } from 'react';
import { LinkToAgentButton } from './LinkToAgentButton';
import {
  Check,
  Copy,
  Loader2,
  Pin,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { BoardChatToolMode, BrandProfile, SlashPromptItem } from '../types/aiBoard';
import { getLocalizedSlashPrompts } from '../data/aiBoardTemplates';
import { aiFetch } from '../utils/aiClientUtils';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface AiBoardPromptsViewProps {
  activeBrand: BrandProfile;
  customPrompts: SlashPromptItem[];
  pinnedPromptIds: string[];
  ultraEcoMode: boolean;
  onSaveCustomPrompt: (prompt: SlashPromptItem) => void;
  onDeleteCustomPrompt: (id: string) => void;
  onTogglePinPrompt: (id: string) => void;
  onRunPromptInChat: (prompt: SlashPromptItem) => void;
}

const PROMPT_CATEGORIES = [
  'All',
  'Pinned',
  'Hooks',
  'Short-Form',
  'YouTube',
  'Carousels',
  'Ads & VSL',
  'Strategy',
] as const;

export const AiBoardPromptsView: React.FC<AiBoardPromptsViewProps> = ({
  activeBrand,
  customPrompts,
  pinnedPromptIds,
  ultraEcoMode,
  onSaveCustomPrompt,
  onDeleteCustomPrompt,
  onTogglePinPrompt,
  onRunPromptInChat,
}) => {
  useRequireNamespace('board');
  const { t } = useLanguage();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Create / Remix form state
  const [rawIdea, setRawIdea] = useState('');
  const [isRemixing, setIsRemixing] = useState(false);
  const [remixError, setRemixError] = useState<string | null>(null);

  const [command, setCommand] = useState('');
  const [label, setLabel] = useState('');
  const [promptCategory, setPromptCategory] = useState('Short-Form');
  const [description, setDescription] = useState('');
  const [promptText, setPromptText] = useState('');
  const [toolMode, setToolMode] = useState<BoardChatToolMode>('short-script');

  const pinnedSet = useMemo(() => new Set(pinnedPromptIds), [pinnedPromptIds]);

  const allPrompts = useMemo(() => {
    const builtIn: SlashPromptItem[] = getLocalizedSlashPrompts().map((p) => ({
      ...p,
      category:
        p.category ||
        (p.toolMode === 'hook-pack'
          ? 'Hooks'
          : p.toolMode === 'carousel'
            ? 'Carousels'
            : p.toolMode === 'youtube-script'
              ? 'YouTube'
              : p.toolMode === 'mindmap'
                ? 'Strategy'
                : 'Short-Form'),
      isCustom: false,
      pinned: pinnedSet.has(p.id),
    }));

    const custom = customPrompts.map((p) => ({
      ...p,
      category: p.category || 'Short-Form',
      isCustom: true,
      pinned: pinnedSet.has(p.id),
    }));

    return [...custom, ...builtIn].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  }, [customPrompts, pinnedSet]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPrompts.filter((p) => {
      if (category === 'Pinned' && !p.pinned) return false;
      if (category !== 'All' && category !== 'Pinned' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.command.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.promptText.toLowerCase().includes(q)
      );
    });
  }, [allPrompts, category, search]);

  const handleAiRemix = async () => {
    if (rawIdea.trim().length < 6 || isRemixing) return;
    setRemixError(null);
    setIsRemixing(true);
    try {
      const resp = await aiFetch('/api/board/remix-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawPrompt: rawIdea.trim(),
          brandName: activeBrand.name,
          ecoMode: ultraEcoMode,
        }),
      });
      const data = (await resp.json()) as {
        remixed?: {
          command: string;
          label: string;
          category: string;
          description: string;
          promptText: string;
        };
        error?: string;
      };
      if (!resp.ok || !data.remixed) throw new Error(data.error || 'Could not remix prompt.');
      setCommand(
        data.remixed.command.startsWith('/') ? data.remixed.command : `/${data.remixed.command}`
      );
      setLabel(data.remixed.label);
      setPromptCategory(data.remixed.category || 'Short-Form');
      setDescription(data.remixed.description);
      setPromptText(data.remixed.promptText);
    } catch (err) {
      setRemixError(err instanceof Error ? err.message : 'Unable to remix prompt.');
    } finally {
      setIsRemixing(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !promptText.trim()) return;
    const cleanCmd = (command.trim() || `/${label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`)
      .replace(/\s+/g, '-')
      .toLowerCase();
    const normalizedCmd = cleanCmd.startsWith('/') ? cleanCmd : `/${cleanCmd}`;
    onSaveCustomPrompt({
      id: `custom-prompt-${Date.now()}`,
      command: normalizedCmd,
      label: label.trim(),
      category: promptCategory,
      description: description.trim() || `Custom ${activeBrand.name} slash prompt`,
      promptText: promptText.trim(),
      toolMode,
      isCustom: true,
      createdAt: new Date().toISOString(),
    });
    setRawIdea('');
    setCommand('');
    setLabel('');
    setDescription('');
    setPromptText('');
    setCreating(false);
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  return (
    <div
      data-testid="ai-board-prompts-view"
      className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 md:pt-16 pb-20 lg:pb-8"
      style={{ backgroundColor: 'var(--ab-canvas-bg)', color: 'var(--ab-text)' }}
    >
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">{t('board:prompts.promptLibrary')}{allPrompts.length})
            </h1>
            <p className="text-xs sm:text-sm text-[var(--ab-muted)] mt-0.5">{t('board:prompts.savePinAndAiRemixCustom')}{' '}<span className="font-mono">{t('board:prompts.slash')}</span>{' '}{t('board:prompts.promptsEveryPromptSavedHereAppears')}{' '}<span className="font-mono">/</span>{' '}{t('board:prompts.inAiChat')}{' '}</p>
          </div>
          <button
            type="button"
            data-testid="prompt-library-new-btn"
            onClick={() => setCreating((v) => !v)}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'var(--ab-accent)' }}
          >
            <Plus className="w-4 h-4" />{t('board:prompts.newSlashPrompt')}{' '}</button>
        </div>

        {/* Create + AI Prompt Remixer Form */}
        {creating && (
          <form
            onSubmit={handleSave}
            className="rounded-2xl border border-[var(--ab-border)] p-4 sm:p-5 space-y-4"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <div className="space-y-2">
              <label className="block text-xs font-semibold">{t('board:prompts.aiPromptRemixerOptional')}{' '}</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={rawIdea}
                  onChange={(e) => setRawIdea(e.target.value)}
                  placeholder={t('board:prompts.describeWhatYouWantEG')}
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
                />
                <button
                  type="button"
                  disabled={isRemixing || rawIdea.trim().length < 6}
                  onClick={() => void handleAiRemix()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-[var(--ab-accent)] text-[var(--ab-accent)] hover:bg-[var(--ab-accent-soft)] cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  {isRemixing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {isRemixing ? 'Remixing...' : t('board:auto.aiUpgradePrompt')}
                </button>
              </div>
              {remixError && (
                <div className="text-xs text-red-400">{remixError}</div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{t('board:prompts.slashCommand')}{' '}</label>
                <input
                  data-testid="prompt-command-input"
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder={t('board:prompts.contrarianHook')}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] font-mono text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{t('board:prompts.title')}{' '}</label>
                <input
                  required
                  data-testid="prompt-label-input"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={t('board:prompts.contrarian3SecondHook')}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{t('board:prompts.category')}{' '}</label>
                <ObsidianSelect
                  ariaLabel={t('board:ariaLabels.promptCategory')}
                  value={promptCategory}
                  onChange={setPromptCategory}
                  options={PROMPT_CATEGORIES.filter((c) => c !== 'All' && c !== 'Pinned').map(
                    (c) => ({
                      value: c,
                      label: c,
                    })
                  )}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[var(--ab-muted)] mb-1">{t('board:prompts.defaultToolMode')}{' '}</label>
                <ObsidianSelect
                  ariaLabel={t('board:ariaLabels.defaultToolMode')}
                  value={toolMode}
                  onChange={(val) => setToolMode(val as BoardChatToolMode)}
                  options={[
                    { value: 'short-script', label: 'Short Script' },
                    { value: 'hook-pack', label: '10 Hooks' },
                    { value: 'carousel', label: 'Carousel' },
                    { value: 'youtube-script', label: 'YT Script' },
                    { value: 'mindmap', label: 'Mindmap' },
                    { value: 'vsl-page', label: 'VSL / Landing Page' },
                    { value: 'static-ad', label: 'Static Ad' },
                    { value: 'chat', label: 'General Chat' },
                  ]}
                />
              </div>
            </div>

            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('board:prompts.short1LineDescriptionOfWhat')}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
            />

            <textarea
              required
              data-testid="prompt-body-input"
              rows={3}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder={t('board:prompts.writeTheExactReusablePromptInstructions')}
              className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs leading-relaxed focus:outline-none focus:border-[var(--ab-accent)]"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="min-h-[44px] sm:min-h-[36px] px-4 py-2 rounded-xl border border-[var(--ab-border)] text-xs text-[var(--ab-muted)] cursor-pointer"
              >{t('board:prompts.cancel')}{' '}</button>
              <button
                type="submit"
                data-testid="prompt-save-btn"
                className="min-h-[44px] sm:min-h-[36px] px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--ab-accent)' }}
              >{t('board:prompts.saveSlashPrompt')}{' '}</button>
            </div>
          </form>
        )}

        {/* Filter Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[var(--ab-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('board:prompts.searchCommandsOrPromptText')}
              className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {PROMPT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  category === cat
                    ? 'border-[var(--ab-accent)] text-white'
                    : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                }`}
                style={
                  category === cat
                    ? { backgroundColor: 'var(--ab-accent)' }
                    : { backgroundColor: 'var(--ab-surface)' }
                }
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Prompt Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl border border-[var(--ab-border)] p-4 flex flex-col justify-between gap-3"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-[var(--ab-muted)] flex items-center gap-1.5">
                      <span className="text-[var(--ab-accent)] font-semibold">{item.command}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.category}</span>
                      {item.isCustom && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{t('board:prompts.custom')}</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold mt-0.5">{item.label}</h3>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <LinkToAgentButton
                      variant="compact"
                      testId={`prompt-link-agent-${item.id}`}
                      asset={{
                        id: item.id,
                        type: 'template',
                        title: item.label,
                        subtitle: `${item.command} · ${item.category}`,
                        payload: {
                          command: item.command,
                          category: item.category,
                          description: item.description,
                          prompt: item.promptText,
                        },
                      }}
                    />
                    <button
                      type="button"
                      aria-label={item.pinned ? t('board:auto.unpin', { v1: item.label }) : t('board:auto.pin', { v1: item.label })}
                      onClick={() => onTogglePinPrompt(item.id)}
                      className={`min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
                        item.pinned
                          ? 'text-[var(--ab-accent)]'
                          : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                      }`}
                    >
                      <Pin className={`w-3.5 h-3.5 ${item.pinned ? 'fill-current' : ''}`} />
                    </button>
                    {item.isCustom && (
                      <button
                        type="button"
                        aria-label={t('board:auto.deletePrompt', { v1: item.label })}
                        onClick={() => onDeleteCustomPrompt(item.id)}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-xs text-[var(--ab-muted)]">{item.description}</p>
                <p
                  className="text-xs leading-relaxed rounded-xl border border-[var(--ab-border)] p-2.5 line-clamp-3"
                  style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                >
                  {item.promptText}
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onRunPromptInChat(item)}
                  className="flex-1 min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                  style={{ backgroundColor: 'var(--ab-accent)' }}
                >
                  <Play className="w-3.5 h-3.5" />{t('board:prompts.runInBoardChat')}{' '}</button>
                <button
                  type="button"
                  onClick={() => handleCopy(item.id, item.promptText)}
                  className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--ab-border)] text-xs text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap"
                >
                  {copiedId === item.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedId === item.id ? t('board:auto.copied') : t('board:agentModals.copy')}
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
