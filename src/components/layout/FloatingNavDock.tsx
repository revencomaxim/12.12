import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Bookmark,
  Calendar,
  CalendarDays,
  Clapperboard,
  Dna,
  FileText,
  Film,
  Inbox,
  Kanban,
  Layers,
  LayoutGrid,
  Lightbulb,
  MessageSquare,
  Music,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  Repeat,
  Repeat2,
  ScanEye,
  Scissors,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Users,
  X,
} from 'lucide-react';
import { LAYER_CLASS } from '../../utils/layerScale';
import type { FloatingDockItemId } from './floatingDockUtils';
import {
  getOrganizedToolDirectory,
  type WorkspaceToolIconKey,
  type WorkspaceToolRegistryItem,
} from './workspaceNavigation';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';

interface DockItemDescriptor {
  id: FloatingDockItemId;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}

const DOCK_ITEM_META: Record<FloatingDockItemId, DockItemDescriptor> = {
  discover: { id: 'discover', label: 'Discover', hint: 'Viral videos & sounds', icon: Radar },
  vault: { id: 'vault', label: 'Library', hint: 'Saved reels, audio & notes', icon: Bookmark },
  studio: { id: 'studio', label: 'Create', hint: 'Scripts & filming', icon: Sparkles },
  'video-editor': { id: 'video-editor', label: 'Video Editor', hint: 'Cut silence & captions', icon: Scissors },
  pipeline: { id: 'pipeline', label: 'Plan', hint: 'Shoot board & calendar', icon: Kanban },
  dna: { id: 'dna', label: 'Profile', hint: 'Voice, niche & plan', icon: Dna },
  brainstorm: { id: 'brainstorm', label: 'Brainstorm', hint: 'Hooks & video ideas', icon: Lightbulb },
  'dm-inbox': { id: 'dm-inbox', label: 'DM Inbox', hint: 'Reels from Instagram DMs', icon: Inbox },
  'video-analyzer': { id: 'video-analyzer', label: 'Video Analyzer', hint: 'Break down hooks', icon: Film },
  carousels: { id: 'carousels', label: 'Carousels', hint: 'Multi-slide photo posts', icon: Layers },
  'content-studio': { id: 'content-studio', label: 'Repurpose', hint: 'Adapt for other platforms', icon: Repeat2 },
  pulse: { id: 'pulse', label: 'Channel Pulse', hint: 'Channel performance stats', icon: Activity },
  notes: { id: 'notes', label: 'Quick Notes', hint: 'Ideas, photos & reminders', icon: StickyNote },
  calendar: { id: 'calendar', label: 'Calendar', hint: '7-day autopilot schedule', icon: CalendarDays },
  storyboard: { id: 'storyboard', label: 'Storyboard', hint: 'Visual scenes & shots', icon: Clapperboard },
};

const TOOL_ICON_MAP: Record<
  WorkspaceToolIconKey,
  React.ComponentType<{ className?: string }>
> = {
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

const CORE_DOCK_IDS: FloatingDockItemId[] = [
  'discover',
  'vault',
  'studio',
  'video-editor',
  'pipeline',
  'dna',
];

const MORE_DOCK_ID_SET = new Set<FloatingDockItemId>([
  'notes',
  'video-analyzer',
  'brainstorm',
  'carousels',
  'storyboard',
  'content-studio',
  'dm-inbox',
  'pulse',
  'calendar',
]);

export interface FloatingNavDockProps {
  activeDockId: FloatingDockItemId;
  activeSurfaceKey?: string;
  onSelectDockItem: (id: FloatingDockItemId) => void;
  onSelectTool?: (item: WorkspaceToolRegistryItem) => void;
  dueReminderCount?: number;
  advancedMode?: boolean;
  onToggleAdvancedMode?: (next: boolean) => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

export const FloatingNavDock: React.FC<FloatingNavDockProps> = ({
  activeDockId,
  activeSurfaceKey,
  onSelectDockItem,
  onSelectTool,
  dueReminderCount = 0,
  advancedMode = true,
  onToggleAdvancedMode,
  collapsed = false,
  onToggleCollapsed,
}) => {
  const [hoveredDockId, setHoveredDockId] = useState<FloatingDockItemId | 'more' | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [toolQuery, setToolQuery] = useState('');
  const dockRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!moreOpen) {
      setToolQuery('');
      return;
    }
    const handlePointerDown = (ev: MouseEvent) => {
      if (dockRef.current && ev.target instanceof Node && !dockRef.current.contains(ev.target)) {
        setMoreOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setMoreOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreOpen]);

  const visibleDockIds = CORE_DOCK_IDS;
  const isMoreActive =
    MORE_DOCK_ID_SET.has(activeDockId) && !visibleDockIds.includes(activeDockId);

  useRequireNamespace('workspace');
  const { t } = useLanguage();

  // Inside the "All Tools" directory, always show all organized tools so newcomers
  // can discover 100% of capabilities in 1 click without hunting behind a hidden switch.
  const directoryGroups = useMemo(
    () => getOrganizedToolDirectory(true, toolQuery, t),
    [toolQuery, t]
  );

  const handleSelectDirectoryTool = (item: WorkspaceToolRegistryItem) => {
    setMoreOpen(false);
    if (item.advancedOnly && !advancedMode && onToggleAdvancedMode) {
      onToggleAdvancedMode(true);
    }
    if (onSelectTool) {
      onSelectTool(item);
      return;
    }
    const fallbackMap: Record<string, FloatingDockItemId> = {
      videoradar: 'discover',
      sounds: 'discover',
      'sfx-vault': 'discover',
      'sound-lab': 'discover',
      tracked: 'discover',
      pulse: 'pulse',
      'video-analyzer': 'video-analyzer',
      studio: 'studio',
      'video-editor': 'video-editor',
      'visual-studio': 'studio',
      carousels: 'carousels',
      storyboard: 'storyboard',
      'content-studio': 'content-studio',
      brainstorm: 'brainstorm',
      aiboard: 'studio',
      vault: 'vault',
      notes: 'notes',
      pipeline: 'pipeline',
      calendar: 'calendar',
      'dm-inbox': 'dm-inbox',
      dna: 'dna',
      settings: 'dna',
    };
    onSelectDockItem(fallbackMap[item.id] ?? 'discover');
  };

  return (
    <nav
      ref={dockRef}
      aria-label={t('workspace:dock.primaryNavAria')}
      data-testid="workspace-floating-dock"
      data-rail-collapsed={collapsed ? 'true' : 'false'}
      className={`hidden md:flex fixed left-3.5 top-1/2 -translate-y-1/2 ${
        moreOpen ? 'z-[80]' : LAYER_CLASS.APP_CHROME
      } items-center gap-2.5 pointer-events-none select-none`}
    >
      {/* Labeled Desktop Navigation Rail (compact icon rail on md or when collapsed, labeled on lg+) */}
      <div
        data-testid="workspace-floating-dock-primary"
        className={`youtumax-float-pill pointer-events-auto relative z-20 flex flex-col gap-1 p-1.5 max-h-[calc(100dvh-28px)] overflow-y-auto rounded-2xl bg-[#111215]/90 backdrop-blur-md border border-white/[0.09] transition-[width] duration-150 ${
          collapsed ? 'w-[52px] items-center' : 'w-[52px] lg:w-[154px]'
        }`}
      >
        {visibleDockIds.map((id) => {
          const item = DOCK_ITEM_META[id];
          const Icon = item.icon;
          const isActive = activeDockId === id;
          const itemLabel = t(`workspace:dock.items.${id}.label`, undefined, item.label);
          const itemHint = t(`workspace:dock.items.${id}.hint`, undefined, item.hint);
          return (
            <div key={id} className="relative group flex items-center w-full">
              <button
                type="button"
                data-testid={`floating-dock-${id}`}
                aria-label={itemLabel}
                aria-current={isActive ? 'page' : undefined}
                onMouseEnter={() => setHoveredDockId(id)}
                onMouseLeave={() => setHoveredDockId((cur) => (cur === id ? null : cur))}
                onClick={(e) => {
                  setHoveredDockId(null);
                  setMoreOpen(false);
                  e.currentTarget.blur();
                  onSelectDockItem(id);
                }}
                className={`relative w-full h-9 rounded-xl flex items-center border cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
                  collapsed
                    ? 'justify-center px-0'
                    : 'justify-center lg:justify-start lg:gap-2.5 lg:px-2.5'
                } ${
                  isActive
                    ? 'bg-[#191a1f] border-white/[0.12] text-[#f7f8f8]'
                    : 'border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-[17px] h-[17px] shrink-0 transition-transform duration-150 ease-out group-hover:scale-105 group-active:scale-95" />
                {!collapsed && (
                  <span className="hidden lg:inline text-[12.5px] font-medium whitespace-nowrap truncate">
                    {itemLabel}
                  </span>
                )}
                {id === 'pipeline' && dueReminderCount > 0 && (
                  <span
                    aria-hidden="true"
                    className={
                      collapsed
                        ? 'absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#22c55e] ring-2 ring-[#111215]'
                        : 'hidden lg:inline-flex ml-auto min-w-[18px] h-[18px] px-1 rounded-full bg-[#22c55e]/15 border border-[#22c55e]/35 font-mono text-[10px] font-semibold text-[#22c55e] items-center justify-center tabular-nums'
                    }
                  >
                    {!collapsed ? dueReminderCount : null}
                  </span>
                )}
              </button>

              {hoveredDockId === id && !moreOpen && (
                <div
                  role="tooltip"
                  className={`pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 z-[70] px-2.5 py-1.5 rounded-lg bg-[#111215] backdrop-blur-md border border-white/[0.14] text-xs shadow-2xl whitespace-nowrap ${
                    collapsed ? 'block' : 'block lg:hidden'
                  }`}
                >
                  <div className="font-medium text-[#f7f8f8]">{itemLabel}</div>
                  <div className="text-[10.5px] text-[#8a8f98]">{itemHint}</div>
                </div>
              )}
            </div>
          );
        })}

        <div className="w-full h-px bg-white/[0.08] my-1" aria-hidden="true" />

        {/* All Tools Directory Trigger */}
        <div className="relative group flex items-center w-full">
          <button
            type="button"
            data-testid="floating-dock-more-btn"
            aria-label={t('workspace:dock.allTools')}
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            onMouseEnter={() => setHoveredDockId('more')}
            onMouseLeave={() => setHoveredDockId((cur) => (cur === 'more' ? null : cur))}
            onClick={(e) => {
              setHoveredDockId(null);
              e.currentTarget.blur();
              setMoreOpen((prev) => !prev);
            }}
            className={`relative w-full h-9 rounded-xl flex items-center border cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
              collapsed
                ? 'justify-center px-0'
                : 'justify-center lg:justify-start lg:gap-2.5 lg:px-2.5'
            } ${
              moreOpen || isMoreActive
                ? 'bg-[#191a1f] border-white/[0.12] text-[#f7f8f8]'
                : 'border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.04]'
            }`}
          >
            <LayoutGrid className="w-[17px] h-[17px] shrink-0" />
            {!collapsed && (
              <span className="hidden lg:inline text-[12.5px] font-medium whitespace-nowrap truncate">
                {t('workspace:dock.allTools')}
              </span>
            )}
            {isMoreActive && !moreOpen && (
              <span
                aria-hidden="true"
                className={
                  collapsed
                    ? 'absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#38bdf8] ring-2 ring-[#111215]'
                    : 'hidden lg:inline-block ml-auto w-1.5 h-1.5 rounded-full bg-[#38bdf8] shrink-0'
                }
              />
            )}
          </button>

          {hoveredDockId === 'more' && !moreOpen && (
            <div
              role="tooltip"
              className={`pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 z-[70] px-2.5 py-1.5 rounded-lg bg-[#111215] backdrop-blur-md border border-white/[0.14] text-xs font-medium text-[#f7f8f8] shadow-2xl whitespace-nowrap ${
                collapsed ? 'block' : 'block lg:hidden'
              }`}
            >
              {t('workspace:dock.allToolsDirectory')}
            </div>
          )}

        </div>

        {/* Quiet Rail Collapse Toggle (lg+ only) */}
        {onToggleCollapsed && (
          <button
            type="button"
            data-testid="floating-dock-collapse-btn"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? t('workspace:dock.expandSidebarAria') : t('workspace:dock.collapseSidebarAria')}
            title={collapsed ? t('workspace:dock.expandSidebarTitle') : t('workspace:dock.collapseSidebarTitle')}
            className={`hidden lg:flex w-full h-8 mt-0.5 rounded-lg items-center text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.05] transition-colors cursor-pointer ${
              collapsed ? 'justify-center px-0' : 'justify-start gap-2 px-2.5'
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <>
                <PanelLeftClose className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[11px] font-medium whitespace-nowrap">{t('workspace:dock.compact')}</span>
              </>
            )}
          </button>
        )}
      </div>

      {moreOpen && (
        <div
          role="menu"
          data-testid="workspace-floating-dock-more-menu"
          className="pointer-events-auto relative z-[80] w-[min(640px,calc(100vw-196px))] max-h-[calc(100dvh-144px)] flex flex-col rounded-2xl bg-[#111215]/98 backdrop-blur-2xl border border-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.78)] overflow-hidden"
        >
          {/* Directory Header & Instant Filter */}
          <div className="shrink-0 px-4 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5 bg-[#08090a]/90">
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[#f7f8f8]">
                {t('workspace:dock.directoryTitle')}
              </div>
              <div className="text-[11px] text-[#8a8f98]">
                {t('workspace:dock.directorySubtitle')}
              </div>
            </div>
            <div className="relative flex-1 min-w-[180px] max-w-[240px]">
              <Search
                className="w-3.5 h-3.5 text-[#8a8f98] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={toolQuery}
                onChange={(e) => setToolQuery(e.target.value)}
                data-testid="desktop-all-tools-search"
                placeholder={t('workspace:dock.searchPlaceholder')}
                aria-label={t('workspace:dock.searchAria')}
                className="w-full h-8 pl-8 pr-7 rounded-lg bg-[#191a1f] border border-white/[0.10] text-xs text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none focus:border-[#7c3aed]"
              />
              {toolQuery && (
                <button
                  type="button"
                  onClick={() => setToolQuery('')}
                  aria-label={t('workspace:dock.clearFilterAria')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Categorized 2-Column Tool Grid */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4">
            {directoryGroups.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#8a8f98]">
                {t('workspace:dock.noToolsMatch', { query: toolQuery })}
              </div>
            ) : (
              directoryGroups.map((bucket) => (
                <section key={bucket.group} aria-label={bucket.label} className="space-y-2">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#8a8f98] px-1">
                    {bucket.label}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {bucket.items.map((item) => {
                      const Icon = TOOL_ICON_MAP[item.icon] || LayoutGrid;
                      const isActive =
                        !item.actionType &&
                        (activeSurfaceKey
                          ? item.surfaceKey === activeSurfaceKey
                          : item.id === activeDockId);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          data-testid={`floating-dock-${item.id}`}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => handleSelectDirectoryTool(item)}
                          className={`w-full min-w-0 overflow-hidden flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#191a1f] border-white/[0.16] text-[#f7f8f8]'
                              : 'bg-[#191a1f]/45 border-white/[0.08] hover:border-white/[0.16] hover:bg-[#191a1f] text-[#d0d6e0]'
                          }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isActive
                                ? 'bg-[#ffffff] text-[#08090a]'
                                : 'bg-[#08090a] border border-white/[0.09] text-[#d0d6e0]'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-semibold text-[#f7f8f8] truncate">
                              {item.label}
                            </div>
                            <div className="text-[11px] text-[#8a8f98] truncate">
                              {item.description}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))
            )}
          </div>

          {/* Footer: Extra Top Tabs Switch */}
          {onToggleAdvancedMode && (
            <div className="shrink-0 px-4 py-2.5 border-t border-white/[0.08] bg-[#08090a]/90">
              <button
                type="button"
                role="switch"
                aria-checked={advancedMode}
                data-testid="floating-dock-advanced-toggle"
                onClick={() => onToggleAdvancedMode(!advancedMode)}
                className="w-full flex items-center justify-between gap-3 text-left cursor-pointer group"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#f7f8f8] group-hover:text-white">
                    {t('workspace:dock.proStudioModeTitle')}
                  </div>
                  <div className="text-[11px] text-[#8a8f98] truncate">
                    {advancedMode
                      ? t('workspace:dock.proStudioModeOnDesc')
                      : t('workspace:dock.proStudioModeOffDesc')}
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    advancedMode ? 'bg-[#7c3aed]' : 'bg-[#191a1f] border border-white/[0.12]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#ffffff] transition-transform ${
                      advancedMode ? 'translate-x-[18px]' : 'translate-x-[3px]'
                    }`}
                  />
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </nav>
  );
};
