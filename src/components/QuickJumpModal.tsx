import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Bookmark,
  Calendar,
  Clapperboard,
  Dna,
  FileText,
  Kanban,
  Layers,
  LayoutGrid,
  Lightbulb,
  MessageSquare,
  Music,
  Palette,
  Plus,
  Radar,
  Repeat,
  ScanEye,
  Scissors,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Users,
  X,
} from 'lucide-react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { useVisualViewport } from '../hooks/useVisualViewport';
import {
  WORKSPACE_TOOL_REGISTRY,
  mapWorkspaceToLegacyTab,
  type ActiveTab,
  type WorkspaceToolIconKey,
  type WorkspaceToolRegistryItem,
} from './layout/workspaceNavigation';
import type { ScriptBlueprint, IdeaNote } from '../types/script';
import type { GlobalCreatorItem, GlobalReelItem } from '../types/reelsFeed';
import { formatCompactMetric, formatOutlierMultiplier } from '../types/reelsFeed';
import { stripMarkdownForPreview } from '../utils/personalHelperBrief';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

const TOOL_ICON_MAP: Record<WorkspaceToolIconKey, React.ComponentType<{ className?: string }>> = {
  radar: Radar,
  music: Music,
  sparkles: Sparkles,
  'audio-waveform': AudioWaveform,
  users: Users,
  'scan-eye': ScanEye,
  activity: Activity,
  'file-text': FileText,
  scissors: Scissors,
  palette: Palette,
  layers: Layers,
  clapperboard: Clapperboard,
  repeat: Repeat,
  lightbulb: Lightbulb,
  'layout-grid': LayoutGrid,
  bookmark: Bookmark,
  'sticky-note': StickyNote,
  kanban: Kanban,
  calendar: Calendar,
  'message-square': MessageSquare,
  dna: Dna,
  settings: Settings,
};

const QUICK_JUMP_BADGE_MAP: Partial<Record<string, string>> = {
  videoradar: 'LIVE',
  aiboard: 'BOARD',
  'visual-studio': 'STUDIO',
  'video-editor': 'EDITOR',
  'content-studio': 'REPURPOSE',
};

export interface QuickJumpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab: (tab: ActiveTab, subView?: string) => void;
  /** Canonical Wave 1/3 tool navigator backed by `navigateWorkspace` in App.tsx */
  onNavigateWorkspaceTool?: (tool: WorkspaceToolRegistryItem) => void;
  onOpenScript: (scriptId: string) => void;
  onOpenNote?: (noteId: string) => void;
  onOpenQuickNote: () => void;
  onOpenQuickIgStories?: () => void;
  onOpenReel?: (reel: GlobalReelItem) => void;
  scripts: ScriptBlueprint[];
  notes?: IdeaNote[];
  cachedReels?: GlobalReelItem[];
  trackedCreators?: GlobalCreatorItem[];
  canViewSystemStatus?: boolean;
}

export interface QuickJumpEntry {
  id: string;
  group:
    | 'Views & Tools'
    | 'Quick Actions'
    | 'Scripts'
    | 'Notes'
    | 'VideoRadar Reels'
    | 'Tracked Creators';
  title: string;
  subtitle: string;
  keywords?: string[];
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  onSelect: () => void;
}

export function buildQuickJumpToolEntries(params: {
  onNavigateTab: (tab: ActiveTab, subView?: string) => void;
  onNavigateWorkspaceTool?: (tool: WorkspaceToolRegistryItem) => void;
  canViewSystemStatus?: boolean;
}): QuickJumpEntry[] {
  const { onNavigateTab, onNavigateWorkspaceTool, canViewSystemStatus = false } = params;

  const registryEntries: QuickJumpEntry[] = WORKSPACE_TOOL_REGISTRY.map((tool) => ({
    id: `view-${tool.id}`,
    group: 'Views & Tools',
    title: tool.label,
    subtitle: tool.description,
    keywords: [...tool.keywords, tool.id, tool.surfaceKey, tool.section, tool.subTab],
    icon: TOOL_ICON_MAP[tool.icon] || LayoutGrid,
    badge: QUICK_JUMP_BADGE_MAP[tool.id],
    onSelect: () => {
      if (onNavigateWorkspaceTool) {
        onNavigateWorkspaceTool(tool);
      } else {
        onNavigateTab(mapWorkspaceToLegacyTab(tool.section, tool.subTab));
      }
    },
  }));

  const hookBankEntry: QuickJumpEntry = {
    id: 'view-hook-bank',
    group: 'Views & Tools',
    title: 'Hook Bank',
    subtitle: 'Saved high-retention viral hooks & blueprints',
    keywords: ['hook', 'hooks', 'hook bank', 'vault', 'blueprints', 'openers'],
    icon: Sparkles,
    onSelect: () => onNavigateTab('library', 'hooks'),
  };

  const systemStatusEntry: QuickJumpEntry[] = canViewSystemStatus
    ? [
        {
          id: 'view-system-status',
          group: 'Views & Tools',
          title: 'System Status',
          subtitle: 'Live Supabase, Cloudflare R2, ScrapeCreators & AI diagnostics',
          keywords: ['status', 'system', 'health', 'diagnostics', 'r2', 'supabase'],
          icon: Activity,
          onSelect: () => onNavigateTab('system-status'),
        },
      ]
    : [];

  return [...registryEntries, hookBankEntry, ...systemStatusEntry];
}

export const QuickJumpModal: React.FC<QuickJumpModalProps> = ({
  isOpen,
  onClose,
  onNavigateTab,
  onNavigateWorkspaceTool,
  onOpenScript,
  onOpenNote,
  onOpenQuickNote,
  onOpenQuickIgStories,
  onOpenReel,
  scripts,
  notes = [],
  cachedReels = [],
  trackedCreators = [],
  canViewSystemStatus = false,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { height: visualViewportHeight, keyboardInset } = useVisualViewport();

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    const onGlobalKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown, true);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', onGlobalKeyDown, true);
    };
  }, [isOpen, onClose]);

  const entries = useMemo<QuickJumpEntry[]>(() => {
    const viewEntries = buildQuickJumpToolEntries({
      onNavigateTab,
      onNavigateWorkspaceTool,
      canViewSystemStatus,
    });

    const quickActions: QuickJumpEntry[] = [
      {
        id: 'act-quick-note',
        group: 'Quick Actions',
        title: 'Capture Quick Idea Note',
        subtitle: 'Save a note or hook to your workspace',
        keywords: ['note', 'capture', 'idea', 'quick'],
        icon: Plus,
        onSelect: () => onOpenQuickNote(),
      },
      ...(onOpenQuickIgStories
        ? [
            {
              id: 'act-quick-ig-stories',
              group: 'Quick Actions' as const,
              title: 'Quick IG Stories',
              subtitle: 'Generate daily Story sparks or repurpose scripts & notes',
              keywords: ['stories', 'ig', 'instagram', 'quick'],
              icon: Sparkles,
              badge: 'STORIES',
              onSelect: () => onOpenQuickIgStories(),
            },
          ]
        : []),
    ];

    const scriptEntries: QuickJumpEntry[] = scripts.slice(0, 12).map((s) => ({
      id: `script-${s.id}`,
      group: 'Scripts',
      title: s.title || 'Untitled Script',
      subtitle: `${s.category || 'Script'} · ${s.targetLength || '30-45s'}`,
      icon: FileText,
      onSelect: () => onOpenScript(s.id),
    }));

    const noteEntries: QuickJumpEntry[] = notes.slice(0, 40).map((n) => {
      const cleanTitle = stripMarkdownForPreview(n.title);
      const cleanBody = stripMarkdownForPreview(n.content);
      const displayTitle = cleanTitle || cleanBody.slice(0, 64) || 'Untitled Note';
      const displaySubtitle =
        cleanBody && cleanBody !== cleanTitle
          ? cleanBody.slice(0, 88)
          : `${n.category || 'note'} · Note`;
      return {
        id: `note-${n.id}`,
        group: 'Notes',
        title: displayTitle,
        subtitle: displaySubtitle,
        icon: Bookmark,
        onSelect: () => {
          if (onOpenNote) {
            onOpenNote(n.id);
          } else {
            onNavigateTab('notes');
          }
        },
      };
    });

    const creatorEntries: QuickJumpEntry[] = trackedCreators.slice(0, 10).map((c) => ({
      id: `creator-${c.handle}`,
      group: 'Tracked Creators',
      title: `@${c.handle}`,
      subtitle: `${c.full_name || c.display_name || 'Creator'} · ${formatCompactMetric(c.median_views)} median views`,
      icon: Users,
      onSelect: () => onNavigateTab('tracked'),
    }));

    const reelEntries: QuickJumpEntry[] = cachedReels.slice(0, 15).map((r) => ({
      id: `reel-${r.shortcode}`,
      group: 'VideoRadar Reels',
      title: r.title || `@${r.creator_handle} Reel`,
      subtitle: `@${r.creator_handle} · ${formatCompactMetric(r.views)} views · ${formatOutlierMultiplier(r.outlier_score)}`,
      icon: Radar,
      onSelect: () => {
        if (onOpenReel) {
          onOpenReel(r);
        } else {
          onNavigateTab('videoradar');
        }
      },
    }));

    const all = [
      ...quickActions,
      ...viewEntries,
      ...scriptEntries,
      ...noteEntries,
      ...creatorEntries,
      ...reelEntries,
    ];

    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 26);
    return all
      .filter(
        (entry) =>
          entry.title.toLowerCase().includes(q) ||
          entry.subtitle.toLowerCase().includes(q) ||
          entry.group.toLowerCase().includes(q) ||
          (entry.keywords && entry.keywords.some((kw) => kw.toLowerCase().includes(q)))
      )
      .slice(0, 24);
  }, [
    query,
    scripts,
    notes,
    cachedReels,
    trackedCreators,
    canViewSystemStatus,
    onNavigateTab,
    onNavigateWorkspaceTool,
    onOpenScript,
    onOpenNote,
    onOpenQuickNote,
    onOpenQuickIgStories,
    onOpenReel,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (entries.length > 0 ? (prev + 1) % entries.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        entries.length > 0 ? (prev - 1 + entries.length) % entries.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = entries[selectedIndex];
      if (target) {
        target.onSelect();
        onClose();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  // Keyboard-safe sizing via VisualViewport so results never clip behind the iOS keyboard
  const availableViewportHeight =
    visualViewportHeight !== null && visualViewportHeight > 0 ? visualViewportHeight : undefined;
  const resultsMaxHeightPx = availableViewportHeight
    ? Math.max(160, Math.min(440, Math.floor(availableViewportHeight - 136)))
    : undefined;
  const topOffsetStyle: React.CSSProperties =
    keyboardInset > 40
      ? { paddingTop: 'max(12px, env(safe-area-inset-top, 12px))', paddingBottom: `${keyboardInset + 12}px` }
      : { paddingTop: 'min(10dvh, 88px)' };

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="quick-jump-command-modal"
      onForceClose={onClose}
      lockScroll
    >
      <div
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-start justify-center px-3 sm:px-4 bg-[#0B0E11]/78 md:backdrop-blur-xs`}
        style={topOffsetStyle}
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('workspace:quickJump.quickJumpCommandPalette')}
          data-testid="quick-jump-modal"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={handleKeyDown}
          className="w-full max-w-[600px] bg-[#13181E] border border-[#222B35] rounded-[14px] overflow-hidden shadow-2xl flex flex-col"
          style={
            availableViewportHeight
              ? { maxHeight: `${Math.max(240, availableViewportHeight - 24)}px` }
              : { maxHeight: '82dvh' }
          }
        >
          {/* Search Input (>= 16px on mobile to prevent iOS Safari auto-zoom) */}
          <div className="flex items-center gap-2.5 px-3.5 sm:px-4 py-2.5 border-b border-[#222B35] shrink-0">
            <Search className="w-4 h-4 text-[#8D99A6] shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('workspace:quickJump.jumpToToolVisualStudio')}
              data-testid="quick-jump-input"
              className="flex-1 min-w-0 bg-transparent text-base sm:text-[14px] text-[#F3F5F7] placeholder:text-[#5B6773] focus:outline-none min-h-[36px]"
            />
            <span className="hidden md:inline [@media(pointer:coarse)]:hidden font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] bg-[#0B0E11] border border-[#222B35] text-[#8D99A6]">{t('workspace:quickJump.esc')}</span>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('workspace:quickJump.closeQuickJump')}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-1.5 text-[#8D99A6] hover:text-[#F3F5F7] rounded-lg cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Results */}
          <div
            data-testid="quick-jump-results"
            className="overflow-y-auto overscroll-contain p-2 space-y-1 flex-1"
            style={
              resultsMaxHeightPx
                ? { maxHeight: `${resultsMaxHeightPx}px` }
                : { maxHeight: '56dvh' }
            }
          >
            {entries.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#8D99A6]">{t('workspace:quickJump.noMatchingToolsScriptsOr')}{query}".
              </div>
            ) : (
              entries.map((entry, idx) => {
                const Icon = entry.icon;
                const active = idx === selectedIndex;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    data-testid={`quick-jump-item-${entry.id}`}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => {
                      entry.onSelect();
                      onClose();
                    }}
                    className={`w-full min-h-[44px] flex items-center justify-between gap-3 px-3 py-2.5 rounded-[8px] text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#123138] border border-[#1D4D57] text-[#F3F5F7]'
                        : 'border border-transparent text-[#D6DEE6] hover:bg-[#192029]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#38bdf8]' : 'text-[#8D99A6]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium truncate">{entry.title}</div>
                        <div className="text-[11px] text-[#8D99A6] truncate">{entry.subtitle}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {entry.badge && (
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] bg-[#123138] text-[#38B27A] border border-[#1D4D57]">
                          {entry.badge}
                        </span>
                      )}
                      <span className="hidden sm:inline font-label text-[10px] uppercase tracking-[0.06em] text-[#5B6773]">
                        {entry.group}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};
