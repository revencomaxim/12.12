import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bookmark,
  CalendarDays,
  Clapperboard,
  Dna,
  Film,
  Inbox,
  Kanban,
  Layers,
  LayoutGrid,
  Lightbulb,
  Radar,
  Repeat2,
  Scissors,
  Sparkles,
  StickyNote,
} from 'lucide-react';
import { LAYER_CLASS } from '../../utils/layerScale';
import type { FloatingDockItemId } from './floatingDockUtils';

interface DockItemDescriptor {
  id: FloatingDockItemId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const DOCK_ITEM_META: Record<FloatingDockItemId, DockItemDescriptor> = {
  discover: { id: 'discover', label: 'Discover', icon: Radar },
  brainstorm: { id: 'brainstorm', label: 'Brainstorm', icon: Lightbulb },
  vault: { id: 'vault', label: 'Vault', icon: Bookmark },
  'dm-inbox': { id: 'dm-inbox', label: 'DM Inbox', icon: Inbox },
  'video-analyzer': { id: 'video-analyzer', label: 'Video Analyzer', icon: Film },
  studio: { id: 'studio', label: 'Studio', icon: Sparkles },
  'video-editor': { id: 'video-editor', label: 'Video Editor', icon: Scissors },
  carousels: { id: 'carousels', label: 'Carousels', icon: Layers },
  'content-studio': { id: 'content-studio', label: 'Repurpose', icon: Repeat2 },
  pipeline: { id: 'pipeline', label: 'Pipeline', icon: Kanban },
  pulse: { id: 'pulse', label: 'My Channel Pulse', icon: Activity },
  dna: { id: 'dna', label: 'Creator DNA', icon: Dna },
  notes: { id: 'notes', label: 'Notes', icon: StickyNote },
  calendar: { id: 'calendar', label: 'Timeline & Calendar', icon: CalendarDays },
  storyboard: { id: 'storyboard', label: 'Storyboard', icon: Clapperboard },
};

const CORE_DOCK_IDS: FloatingDockItemId[] = [
  'discover',
  'vault',
  'studio',
  'video-editor',
  'pipeline',
  'dna',
];

const CORE_MORE_DOCK_IDS: FloatingDockItemId[] = ['notes'];

const ADVANCED_MORE_DOCK_IDS: FloatingDockItemId[] = [
  'video-analyzer',
  'brainstorm',
  'carousels',
  'storyboard',
  'content-studio',
  'dm-inbox',
  'pulse',
  'calendar',
];

const MORE_DOCK_ID_SET = new Set<FloatingDockItemId>([
  ...CORE_MORE_DOCK_IDS,
  ...ADVANCED_MORE_DOCK_IDS,
]);

export interface FloatingNavDockProps {
  activeDockId: FloatingDockItemId;
  onSelectDockItem: (id: FloatingDockItemId) => void;
  dueReminderCount?: number;
  advancedMode?: boolean;
  onToggleAdvancedMode?: (next: boolean) => void;
}

export const FloatingNavDock: React.FC<FloatingNavDockProps> = ({
  activeDockId,
  onSelectDockItem,
  dueReminderCount = 0,
  advancedMode = false,
  onToggleAdvancedMode,
}) => {
  const [hoveredDockId, setHoveredDockId] = useState<FloatingDockItemId | 'more' | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const dockRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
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

  const isMoreActive = MORE_DOCK_ID_SET.has(activeDockId);
  const visibleMoreIds = advancedMode
    ? [...CORE_MORE_DOCK_IDS, ...ADVANCED_MORE_DOCK_IDS]
    : CORE_MORE_DOCK_IDS;

  return (
    <nav
      ref={dockRef}
      aria-label="Workspace floating dock"
      data-testid="workspace-floating-dock"
      className={`hidden md:flex fixed left-4 top-1/2 -translate-y-1/2 ${LAYER_CLASS.APP_CHROME} items-center gap-2.5 pointer-events-none select-none`}
    >
      {/* Clean Single-Column Floating Glass Dock (5 core destinations + More tools flyout) */}
      <div
        data-testid="workspace-floating-dock-primary"
        className="youtumax-float-pill pointer-events-auto relative z-20 flex flex-col items-center gap-1.5 py-2.5 px-1.5 rounded-2xl bg-[#111419]/80 backdrop-blur-xl border border-white/[0.10] shadow-[0_14px_38px_rgba(0,0,0,0.5)]"
      >
        {CORE_DOCK_IDS.map((id) => {
          const item = DOCK_ITEM_META[id];
          const Icon = item.icon;
          const isActive = activeDockId === id;
          return (
            <div key={id} className="relative group flex items-center justify-center">
              <button
                type="button"
                data-testid={`floating-dock-${id}`}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                onMouseEnter={() => setHoveredDockId(id)}
                onMouseLeave={() => setHoveredDockId((cur) => (cur === id ? null : cur))}
                onClick={(e) => {
                  setHoveredDockId(null);
                  setMoreOpen(false);
                  e.currentTarget.blur();
                  onSelectDockItem(id);
                }}
                className={`relative w-9 h-9 rounded-xl flex items-center justify-center border cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70 ${
                  isActive
                    ? 'bg-amber-500/18 border-amber-500/40 text-[#F59E0B] shadow-[0_0_16px_rgba(245,158,11,0.18)]'
                    : 'border-transparent text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-[17px] h-[17px] shrink-0 transition-transform duration-150 ease-out group-hover:scale-110 group-active:scale-90" />
                {id === 'pipeline' && dueReminderCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#F59E0B] ring-2 ring-[#111419]"
                  />
                )}
              </button>

              {hoveredDockId === id && !moreOpen && (
                <div
                  role="tooltip"
                  className="pointer-events-none absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-[70] px-2.5 py-1.5 rounded-lg bg-[#0D1015] backdrop-blur-md border border-white/[0.14] text-xs font-medium text-[#F8FAFC] shadow-2xl whitespace-nowrap"
                >
                  {item.label}
                  {id === 'pipeline' && dueReminderCount > 0 && (
                    <span className="ml-1.5 font-mono text-[10px] text-[#F59E0B] tabular-nums">
                      {dueReminderCount}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}

        <div className="w-5 h-px bg-white/[0.08] my-0.5" aria-hidden="true" />

        {/* More Tools Toggle */}
        <div className="relative group flex items-center justify-center">
          <button
            type="button"
            data-testid="floating-dock-more-btn"
            aria-label="More tools"
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            onMouseEnter={() => setHoveredDockId('more')}
            onMouseLeave={() => setHoveredDockId((cur) => (cur === 'more' ? null : cur))}
            onClick={(e) => {
              setHoveredDockId(null);
              e.currentTarget.blur();
              setMoreOpen((prev) => !prev);
            }}
            className={`relative w-9 h-9 rounded-xl flex items-center justify-center border cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70 ${
              moreOpen || isMoreActive
                ? 'bg-amber-500/18 border-amber-500/40 text-[#F59E0B]'
                : 'border-transparent text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.06]'
            }`}
          >
            <LayoutGrid className="w-[17px] h-[17px] shrink-0" />
          </button>

          {hoveredDockId === 'more' && !moreOpen && (
            <div
              role="tooltip"
              className="pointer-events-none absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-[70] px-2.5 py-1.5 rounded-lg bg-[#0D1015] backdrop-blur-md border border-white/[0.14] text-xs font-medium text-[#F8FAFC] shadow-2xl whitespace-nowrap"
            >
              {advancedMode ? 'All Studios' : 'Notes & Advanced'}
            </div>
          )}

          {moreOpen && (
            <div
              role="menu"
              data-testid="workspace-floating-dock-more-menu"
              className="pointer-events-auto absolute left-[calc(100%+12px)] bottom-0 z-[80] w-60 rounded-2xl bg-[#111419]/95 backdrop-blur-xl border border-white/[0.12] p-2 shadow-[0_18px_48px_rgba(0,0,0,0.65)] flex flex-col gap-1"
            >
              <div className="px-2 py-1 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#8D99A6]">
                  Workspace Tools
                </span>
                <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                  {advancedMode ? 'Full Suite' : 'Core Loop'}
                </span>
              </div>

              {visibleMoreIds.map((id) => {
                const item = DOCK_ITEM_META[id];
                const Icon = item.icon;
                const isActive = activeDockId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="menuitem"
                    data-testid={`floating-dock-${id}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      setMoreOpen(false);
                      onSelectDockItem(id);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer text-left ${
                      isActive
                        ? 'bg-amber-500/18 text-[#F59E0B] font-semibold'
                        : 'text-[#D4D4D8] hover:text-[#F8FAFC] hover:bg-white/[0.06]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}

              {onToggleAdvancedMode && (
                <>
                  <div className="h-px bg-white/[0.08] my-1" aria-hidden="true" />
                  <button
                    type="button"
                    role="switch"
                    aria-checked={advancedMode}
                    data-testid="floating-dock-advanced-toggle"
                    onClick={() => onToggleAdvancedMode(!advancedMode)}
                    className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F3F5F7]">
                        Advanced Studios
                      </div>
                      <div className="text-[11px] text-[#8D99A6] truncate">
                        {advancedMode
                          ? 'Board, Carousels, Visuals & DM on'
                          : 'Unlock 11 extra power studios'}
                      </div>
                    </div>
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        advancedMode ? 'bg-[#E89D3C]' : 'bg-[#222B35]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#0B0E11] transition-transform ${
                          advancedMode ? 'translate-x-[18px]' : 'translate-x-[3px]'
                        }`}
                      />
                    </span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </nav>
  );
};
