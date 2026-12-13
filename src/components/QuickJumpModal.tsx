import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bookmark,
  Calendar,
  Clapperboard,
  Compass,
  FileText,
  Film,
  Layers,
  LayoutGrid,
  MessageSquare,
  Music,
  Plus,
  Radar,
  Search,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import type { ActiveTab } from './TopBar';
import type { ScriptBlueprint } from '../types/script';
import type { GlobalCreatorItem, GlobalReelItem } from '../types/reelsFeed';
import { formatCompactMetric, formatOutlierMultiplier } from '../types/reelsFeed';
import type { IdeaNote } from '../types/script';
import { stripMarkdownForPreview } from '../utils/personalHelperBrief';

interface QuickJumpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab: (tab: ActiveTab, subView?: string) => void;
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

interface QuickJumpEntry {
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
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  onSelect: () => void;
}

export const QuickJumpModal: React.FC<QuickJumpModalProps> = ({
  isOpen,
  onClose,
  onNavigateTab,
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
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  const entries = useMemo<QuickJumpEntry[]>(() => {
    const viewEntries: QuickJumpEntry[] = [
      {
        id: 'view-board',
        group: 'Views & Tools',
        title: 'AI Agent Board',
        subtitle: 'Spatial boards, prompts, vault, templates & AI Agent',
        icon: LayoutGrid,
        badge: 'HOME',
        onSelect: () => onNavigateTab('aiboard'),
      },
      {
        id: 'view-studio',
        group: 'Views & Tools',
        title: 'Script Studio',
        subtitle: 'Write, timecode, and refine scripts',
        icon: FileText,
        onSelect: () => onNavigateTab('studio'),
      },
      {
        id: 'view-schedule',
        group: 'Views & Tools',
        title: 'Schedule & Focus',
        subtitle: 'Calendar, priority notes, and focus sprint',
        icon: Calendar,
        onSelect: () => onNavigateTab('schedule'),
      },
      {
        id: 'view-videoradar',
        group: 'Views & Tools',
        title: 'VideoRadar',
        subtitle: 'All Niche Winners, Tracked Channels & My Vault',
        icon: Radar,
        badge: 'LIVE',
        onSelect: () => onNavigateTab('videoradar'),
      },
      {
        id: 'view-analyzer',
        group: 'Views & Tools',
        title: 'Video Analyzer',
        subtitle: 'Shot-by-shot teardown & script learnings',
        icon: Film,
        onSelect: () => onNavigateTab('analyzer'),
      },
      {
        id: 'view-dm-inbox',
        group: 'Views & Tools',
        title: 'DM Inbox',
        subtitle: 'Instagram Reel DMs, transcripts & pairing inbox',
        icon: MessageSquare,
        onSelect: () => onNavigateTab('library', 'dm-inbox'),
      },
      {
        id: 'view-notes',
        group: 'Views & Tools',
        title: 'Notes',
        subtitle: 'Quick Notes, photo captures & reminders',
        icon: FileText,
        onSelect: () => onNavigateTab('notes'),
      },
      {
        id: 'view-performance',
        group: 'Views & Tools',
        title: 'My Channel',
        subtitle: 'Connected handle & outlier performance tracking',
        icon: TrendingUp,
        onSelect: () => onNavigateTab('performance'),
      },
      {
        id: 'view-profile',
        group: 'Views & Tools',
        title: 'Profile & Brand DNA',
        subtitle: 'Brand Identity, Voice DNA, interests & account controls',
        icon: UserCheck,
        onSelect: () => onNavigateTab('profile'),
      },
      ...(canViewSystemStatus
        ? [
            {
              id: 'view-status',
              group: 'Views & Tools' as const,
              title: 'System Status',
              subtitle: 'Live Supabase, Cloudflare R2, ScrapeCreators & AI diagnostics',
              icon: Activity,
              onSelect: () => onNavigateTab('system-status'),
            },
          ]
        : []),
      {
        id: 'view-brainstorm',
        group: 'Views & Tools',
        title: 'Brainstorm',
        subtitle: 'Generate high-retention video angles',
        icon: Sparkles,
        onSelect: () => onNavigateTab('brainstorm'),
      },
      {
        id: 'view-storyboard',
        group: 'Views & Tools',
        title: 'Storyboard',
        subtitle: '6-frame visual & lighting shot plan',
        icon: Clapperboard,
        onSelect: () => onNavigateTab('storyboard'),
      },
      {
        id: 'view-carousels',
        group: 'Views & Tools',
        title: 'Carousels',
        subtitle: 'IG slide deck designer & planner',
        icon: Layers,
        onSelect: () => onNavigateTab('carousels'),
      },
      {
        id: 'view-sound',
        group: 'Views & Tools',
        title: 'Sound Lab',
        subtitle: 'SFX & soundtrack blueprints',
        icon: Music,
        onSelect: () => onNavigateTab('sound'),
      },
    ];

    const quickActions: QuickJumpEntry[] = [
      {
        id: 'act-quick-note',
        group: 'Quick Actions',
        title: 'Capture Quick Idea Note',
        subtitle: 'Save a note or hook to your workspace',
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
    if (!q) return all.slice(0, 18);
    return all
      .filter(
        (entry) =>
          entry.title.toLowerCase().includes(q) ||
          entry.subtitle.toLowerCase().includes(q) ||
          entry.group.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [query, scripts, notes, cachedReels, trackedCreators, canViewSystemStatus, onNavigateTab, onOpenScript, onOpenNote, onOpenQuickNote, onOpenQuickIgStories, onOpenReel]);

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

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="quick-jump-command-modal"
      onForceClose={onClose}
      lockScroll
    >
      <div
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-start justify-center pt-[12vh] px-4 bg-[#0B0E11]/75 backdrop-blur-xs`}
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-label="Quick Jump Command Palette"
          data-testid="quick-jump-modal"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={handleKeyDown}
          className="w-full max-w-[600px] bg-[#13181E] border border-[#222B35] rounded-[12px] overflow-hidden shadow-2xl"
        >
          {/* Search Input */}
          <div className="flex items-center gap-3 px-4 py-3 border-b border-[#222B35]">
            <Search className="w-4 h-4 text-[#8D99A6] shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Jump to view, script, note, DM Inbox, Reel..."
              data-testid="quick-jump-input"
              className="flex-1 bg-transparent text-[14px] text-[#F3F5F7] placeholder:text-[#5B6773] focus:outline-none"
            />
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] bg-[#0B0E11] border border-[#222B35] text-[#8D99A6]">
              ESC
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Quick Jump"
              className="p-1 text-[#8D99A6] hover:text-[#F3F5F7] rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Results */}
          <div className="max-h-[52vh] overflow-y-auto p-2 space-y-1">
            {entries.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#8D99A6]">
                No matching views, scripts, or Reels found for "{query}".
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
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-[6px] text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#123138] border border-[#1D4D57] text-[#F3F5F7]'
                        : 'border border-transparent text-[#D6DEE6] hover:bg-[#192029]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#E89D3C]' : 'text-[#8D99A6]'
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
                      <span className="font-label text-[10px] uppercase tracking-[0.06em] text-[#5B6773]">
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
