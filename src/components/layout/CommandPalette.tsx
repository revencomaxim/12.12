import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  BarChart3,
  Bookmark,
  Calendar,
  Clapperboard,
  Compass,
  CreditCard,
  FileText,
  Film,
  Inbox,
  Kanban,
  Layers,
  LayoutGrid,
  Lightbulb,
  Music,
  Palette,
  Plus,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  StickyNote,
  User,
  X,
} from 'lucide-react';
import type { ScriptBlueprint } from '../../types/script';

export type CommandPaletteCategory = 'Destinations' | 'Tools' | 'Projects';

export interface CommandPaletteAction {
  id: string;
  title: string;
  subtitle: string;
  category: CommandPaletteCategory;
  keywords: string[];
  shortcutHint?: string;
  requiresOwner?: boolean;
  scriptId?: string;
}

export interface BuildCommandPaletteActionsParams {
  isOwner?: boolean;
  scripts?: ReadonlyArray<Pick<ScriptBlueprint, 'id' | 'title' | 'category' | 'archived' | 'updatedAt'>>;
}

export function buildCommandPaletteActions(
  params: BuildCommandPaletteActionsParams
): CommandPaletteAction[] {
  const { isOwner = false, scripts = [] } = params;

  const destinations: CommandPaletteAction[] = [
    {
      id: 'dest-explore',
      title: 'Explore',
      subtitle: 'Trending Reels beating their channel average',
      category: 'Destinations',
      keywords: ['explore', 'videoradar', 'radar', 'for you', 'discover', 'feed', 'viral'],
    },
    {
      id: 'dest-projects',
      title: 'Projects',
      subtitle: 'All drafts, scripts, shot lists & edits',
      category: 'Destinations',
      keywords: ['projects', 'drafts', 'studio', 'library', 'create'],
    },
    {
      id: 'dest-insights',
      title: 'Insights',
      subtitle: "What's working on your Instagram",
      category: 'Destinations',
      keywords: ['insights', 'channel pulse', 'pulse', 'analytics', 'stats', 'views'],
    },
    {
      id: 'dest-style',
      title: 'Style',
      subtitle: 'Auto-learned from your niche & best Reels',
      category: 'Destinations',
      keywords: ['style', 'your style', 'creator dna', 'dna', 'voice', 'profile'],
    },
  ];

  const tools: CommandPaletteAction[] = [
    {
      id: 'tool-shot-list',
      title: 'Shot List (9:16)',
      subtitle: '9:16 visual beats & filming cues',
      category: 'Tools',
      keywords: ['shot', 'shot list', 'shots', 'visual studio', '9:16', 'frames', 'storyboard', 'visual'],
    },
    {
      id: 'tool-new-reel-script',
      title: 'New Reel Script',
      subtitle: 'Start a fresh guided Reel brief in your voice',
      category: 'Tools',
      keywords: ['new', 'new reel', 'new script', 'create', 'brief', 'adapt', 'write'],
    },
    {
      id: 'tool-saved-outliers',
      title: 'Saved Outliers',
      subtitle: 'Open Reels saved inside Explore',
      category: 'Tools',
      keywords: ['saved', 'outliers', 'bookmarks', 'vault', 'reference'],
    },
    {
      id: 'tool-all-drafts',
      title: 'All Drafts & Library',
      subtitle: 'Browse saved scripts, hooks & blueprints',
      category: 'Tools',
      keywords: ['all drafts', 'drafts', 'library', 'blueprints', 'hooks'],
    },
    {
      id: 'tool-script',
      title: 'Script',
      subtitle: 'Written in your voice — beat-by-beat & teleprompter',
      category: 'Tools',
      keywords: ['script', 'script studio', 'teleprompter', 'beats', 'production studio'],
    },
    {
      id: 'tool-video-editor',
      title: 'Local Video Editor',
      subtitle: 'Timeline, captions & export (0 cr local)',
      category: 'Tools',
      keywords: ['edit', 'editor', 'local video editor', 'video editor', 'rough cut', 'captions', 'mp4', 'cut'],
    },
    {
      id: 'tool-channel-insights',
      title: 'Channel Insights',
      subtitle: "What's working on your Instagram",
      category: 'Tools',
      keywords: ['channel insights', 'insights', 'channel pulse', 'pulse', 'metrics', 'reels'],
    },
    {
      id: 'tool-tune-style',
      title: 'Tune Your Style',
      subtitle: 'Auto-learned voice, niche & never-say preferences',
      category: 'Tools',
      keywords: ['tune', 'style', 'your style', 'voice', 'dna', 'niche', 'tone', 'preferences'],
    },
    {
      id: 'tool-plan-billing',
      title: 'Plan & Billing',
      subtitle: 'Credits wallet, EUR plans, top-ups & Stripe portal',
      category: 'Tools',
      keywords: ['plan', 'billing', 'credits', 'upgrade', 'top up', 'subscription', 'stripe', 'eur'],
    },
    {
      id: 'tool-account',
      title: 'Account & Settings',
      subtitle: 'Connected Instagram, cloud sync & sign out',
      category: 'Tools',
      keywords: ['account', 'settings', 'instagram', 'sync', 'backup', 'sign out'],
    },
    ...(isOwner
      ? [
          {
            id: 'tool-admin-panel',
            title: 'Admin Panel',
            subtitle: 'Instagram data providers, vault counters & telemetry',
            category: 'Tools' as const,
            keywords: ['admin', 'system status', 'providers', 'vault', 'telemetry', 'owner'],
            requiresOwner: true,
          },
        ]
      : []),
    {
      id: 'tool-strategy-board',
      title: 'Strategy Board',
      subtitle: 'Plan campaigns visually with AI Coach',
      category: 'Tools',
      keywords: ['strategy board', 'board', 'canvas', 'ai board', 'campaign'],
    },
    {
      id: 'tool-carousels',
      title: 'Carousels',
      subtitle: 'Build multi-slide photo posts',
      category: 'Tools',
      keywords: ['carousel', 'carousels', 'slides', 'deck', 'photos'],
    },
    {
      id: 'tool-storyboard',
      title: 'Storyboard',
      subtitle: 'Map out filming shots & visual scenes',
      category: 'Tools',
      keywords: ['storyboard', 'scenes', 'b-roll', 'filming'],
    },
    {
      id: 'tool-calendar',
      title: 'Content Calendar',
      subtitle: 'Schedule filming sessions & posting dates',
      category: 'Tools',
      keywords: ['calendar', 'schedule', 'timeline', 'dates', 'plan'],
    },
    {
      id: 'tool-production-board',
      title: 'Production Board',
      subtitle: 'Track ideas from draft to posted',
      category: 'Tools',
      keywords: ['production board', 'pipeline', 'kanban', 'shoot board'],
    },
    {
      id: 'tool-sounds',
      title: 'Sounds & SFX',
      subtitle: 'Trending audio library & sound effects vault',
      category: 'Tools',
      keywords: ['sounds', 'music', 'audio', 'sfx', 'sound lab'],
    },
    {
      id: 'tool-quick-notes',
      title: 'Quick Notes',
      subtitle: 'Ideas, photos & reminders',
      category: 'Tools',
      keywords: ['notes', 'quick notes', 'reminders', 'capture'],
    },
    {
      id: 'tool-dm-inbox',
      title: 'DM Inbox',
      subtitle: 'Reels sent from Instagram DMs',
      category: 'Tools',
      keywords: ['dm', 'inbox', 'instagram dm', 'messages'],
    },
    {
      id: 'tool-video-analyzer',
      title: 'Video Analyzer',
      subtitle: 'Break down hooks, pacing & retention beats',
      category: 'Tools',
      keywords: ['analyzer', 'video analyzer', 'breakdown', 'blueprint'],
    },
  ];

  const projects: CommandPaletteAction[] = [...scripts]
    .filter((s) => !s.archived && s.id)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, 12)
    .map((s) => ({
      id: `project-${s.id}`,
      title: s.title?.trim() || 'Untitled Script',
      subtitle: s.category ? `Project · ${s.category}` : 'Saved project draft',
      category: 'Projects' as const,
      keywords: ['project', 'script', s.category || '', s.title || ''].filter(Boolean),
      scriptId: s.id,
    }));

  return [...destinations, ...tools, ...projects];
}

function fuzzySubsequenceScore(haystack: string, needle: string): number {
  let hIdx = 0;
  let score = 0;
  let consecutive = 0;
  for (let nIdx = 0; nIdx < needle.length; nIdx += 1) {
    const ch = needle[nIdx];
    const found = haystack.indexOf(ch, hIdx);
    if (found === -1) return 0;
    if (found === hIdx) {
      consecutive += 1;
      score += 8 + consecutive * 3;
    } else {
      consecutive = 0;
      score += 4;
    }
    hIdx = found + 1;
  }
  return score;
}

export function filterCommandPaletteActions(
  actions: ReadonlyArray<CommandPaletteAction>,
  query: string
): CommandPaletteAction[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...actions];

  const scored: Array<{ action: CommandPaletteAction; score: number; index: number }> = [];

  for (let i = 0; i < actions.length; i += 1) {
    const action = actions[i];
    const title = action.title.toLowerCase();
    const subtitle = action.subtitle.toLowerCase();
    const keywords = action.keywords.map((k) => k.toLowerCase());

    let score = 0;
    if (title === q) {
      score = 1000;
    } else if (title.startsWith(q)) {
      score = 900 - Math.min(title.length, 50);
    } else if (title.includes(` ${q}`)) {
      score = 760 - Math.min(title.indexOf(` ${q}`), 40);
    } else if (title.includes(q)) {
      score = 680 - Math.min(title.indexOf(q), 40);
    } else if (keywords.some((k) => k === q)) {
      score = 640;
    } else if (keywords.some((k) => k.startsWith(q))) {
      score = 590;
    } else if (keywords.some((k) => k.includes(q))) {
      score = 500;
    } else if (subtitle.includes(q)) {
      score = 380;
    } else {
      const fTitle = fuzzySubsequenceScore(title, q);
      const fKw = keywords.reduce((best, k) => Math.max(best, fuzzySubsequenceScore(k, q)), 0);
      score = Math.max(fTitle, fKw);
    }

    if (score > 0) {
      // Slight tie-breaker favoring Tools over Destinations on direct tool names like "Shot"
      if (action.category === 'Tools' && title.startsWith(q)) {
        score += 15;
      }
      scored.push({ action, score, index: i });
    }
  }

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  return scored.map((entry) => entry.action);
}

function getActionIcon(action: CommandPaletteAction): React.ComponentType<{ className?: string }> {
  switch (action.id) {
    case 'dest-explore':
      return Compass;
    case 'dest-projects':
      return Layers;
    case 'dest-insights':
    case 'tool-channel-insights':
      return BarChart3;
    case 'dest-style':
    case 'tool-tune-style':
      return Sparkles;
    case 'tool-new-reel-script':
      return Plus;
    case 'tool-saved-outliers':
      return Bookmark;
    case 'tool-all-drafts':
      return Layers;
    case 'tool-script':
      return FileText;
    case 'tool-shot-list':
      return Palette;
    case 'tool-video-editor':
      return Scissors;
    case 'tool-plan-billing':
      return CreditCard;
    case 'tool-account':
      return User;
    case 'tool-admin-panel':
      return ShieldCheck;
    case 'tool-strategy-board':
      return LayoutGrid;
    case 'tool-carousels':
      return Layers;
    case 'tool-storyboard':
      return Clapperboard;
    case 'tool-calendar':
      return Calendar;
    case 'tool-production-board':
      return Kanban;
    case 'tool-sounds':
      return Music;
    case 'tool-quick-notes':
      return StickyNote;
    case 'tool-dm-inbox':
      return Inbox;
    case 'tool-video-analyzer':
      return Film;
    default:
      return action.category === 'Projects' ? FileText : Lightbulb;
  }
}

export interface CommandPaletteProps {
  isOpen: boolean;
  isOwner?: boolean;
  scripts?: ReadonlyArray<Pick<ScriptBlueprint, 'id' | 'title' | 'category' | 'archived' | 'updatedAt'>>;
  onClose: () => void;
  onExecuteAction: (action: CommandPaletteAction) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  isOwner = false,
  scripts = [],
  onClose,
  onExecuteAction,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const allActions = useMemo(
    () => buildCommandPaletteActions({ isOwner, scripts }),
    [isOwner, scripts]
  );
  const filteredActions = useMemo(
    () => filterCommandPaletteActions(allActions, query),
    [allActions, query]
  );

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    setActiveIndex(0);
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-active-item="true"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const grouped: Array<{ category: CommandPaletteCategory; items: Array<{ action: CommandPaletteAction; flatIndex: number }> }> = [];
  const categoryOrder: CommandPaletteCategory[] = ['Destinations', 'Tools', 'Projects'];
  const flatByCategory = new Map<CommandPaletteCategory, Array<{ action: CommandPaletteAction; flatIndex: number }>>();
  filteredActions.forEach((action, flatIndex) => {
    const arr = flatByCategory.get(action.category) ?? [];
    arr.push({ action, flatIndex });
    flatByCategory.set(action.category, arr);
  });
  for (const cat of categoryOrder) {
    const items = flatByCategory.get(cat);
    if (items && items.length > 0) {
      grouped.push({ category: cat, items });
    }
  }

  const runAction = (action: CommandPaletteAction) => {
    onClose();
    onExecuteAction(action);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredActions.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % filteredActions.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredActions.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + filteredActions.length) % filteredActions.length);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredActions[activeIndex];
      if (target) runAction(target);
    }
  };

  return createPortal(
    <div
      data-testid="command-palette-backdrop"
      onClick={onClose}
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-[95] flex items-start justify-center bg-black/72 backdrop-blur-sm pt-[12vh] px-4 pb-6"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search and quick actions"
        data-testid="command-palette-dialog"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[580px] rounded-2xl bg-[#111215] border border-white/[0.12] shadow-[0_24px_72px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col max-h-[72dvh]"
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/[0.08] bg-[#08090a]/60 shrink-0">
          <Search className="w-4 h-4 text-[#8a8f98] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to Explore, Shot List, Billing, or a script..."
            aria-label="Filter destinations, tools, and projects"
            data-testid="command-palette-input"
            className="flex-1 min-w-0 bg-transparent text-base md:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-[#191a1f] border border-white/[0.09] font-mono text-[10px] text-[#8a8f98] shrink-0">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div
          ref={listRef}
          role="listbox"
          aria-label="Matching actions"
          className="flex-1 min-h-0 overflow-y-auto p-2 space-y-3"
        >
          {grouped.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8a8f98]">
              No matches for &ldquo;{query}&rdquo;. Try Explore, Shot List, Edit, or Billing.
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.category} className="space-y-1">
                <div className="px-2.5 pt-1 text-[10.5px] font-mono uppercase tracking-[0.08em] text-[#8a8f98]">
                  {group.category}
                </div>
                {group.items.map(({ action, flatIndex }) => {
                  const Icon = getActionIcon(action);
                  const isActive = flatIndex === activeIndex;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      data-active-item={isActive ? 'true' : 'false'}
                      data-testid={`command-palette-item-${action.id}`}
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={() => runAction(action)}
                      className={`w-full min-h-[44px] flex items-center gap-3 px-2.5 py-2 rounded-xl text-left border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#191a1f] border-white/[0.14] text-[#f7f8f8]'
                          : 'bg-transparent border-transparent text-[#d0d6e0] hover:bg-[#191a1f]/70'
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-lg border shrink-0 ${
                          isActive
                            ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff]'
                            : 'bg-[#08090a] text-[#d0d6e0] border-white/[0.09]'
                        }`}
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[13px] font-semibold text-[#f7f8f8] truncate">
                          {action.title}
                        </span>
                        <span className="block text-[11px] text-[#8a8f98] truncate">
                          {action.subtitle}
                        </span>
                      </span>
                      {isActive && (
                        <ArrowRight className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer Hints */}
        <div className="hidden sm:flex items-center justify-between px-4 py-2 border-t border-white/[0.08] bg-[#08090a]/60 text-[11px] text-[#8a8f98] shrink-0">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1 py-0.5 rounded bg-[#191a1f] border border-white/[0.09] font-mono text-[10px]">↑↓</kbd>
              <span>Navigate</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1 py-0.5 rounded bg-[#191a1f] border border-white/[0.09] font-mono text-[10px]">↵</kbd>
              <span>Open</span>
            </span>
          </div>
          <span className="font-mono text-[10px]">⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default CommandPalette;
