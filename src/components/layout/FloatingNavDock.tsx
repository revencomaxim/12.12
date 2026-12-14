import React, { useCallback, useState } from 'react';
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
  Lightbulb,
  Radar,
  Repeat2,
  Sparkles,
  StickyNote,
} from 'lucide-react';
import { LAYER_CLASS } from '../../utils/layerScale';
import {
  isPrimaryDockItemId,
  isSecondaryDockItemId,
  loadPrimaryDockOrder,
  loadSecondaryDockOrder,
  reorderPrimaryDockIds,
  reorderSecondaryDockIds,
  savePrimaryDockOrder,
  saveSecondaryDockOrder,
  type FloatingDockItemId,
  type PrimaryDockItemId,
  type SecondaryDockItemId,
} from './floatingDockUtils';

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
  carousels: { id: 'carousels', label: 'Carousels', icon: Layers },
  'content-studio': { id: 'content-studio', label: 'Repurpose', icon: Repeat2 },
  pipeline: { id: 'pipeline', label: 'Pipeline', icon: Kanban },
  pulse: { id: 'pulse', label: 'My Channel Pulse', icon: Activity },
  dna: { id: 'dna', label: 'Creator DNA', icon: Dna },
  notes: { id: 'notes', label: 'Notes', icon: StickyNote },
  calendar: { id: 'calendar', label: 'Timeline & Calendar', icon: CalendarDays },
  storyboard: { id: 'storyboard', label: 'Storyboard', icon: Clapperboard },
};

type DockPillGroup = 'primary' | 'secondary';

interface DragState {
  group: DockPillGroup;
  id: FloatingDockItemId;
}

interface DropTargetState {
  group: DockPillGroup;
  id: FloatingDockItemId;
  position: 'before' | 'after';
}

export interface FloatingNavDockProps {
  activeDockId: FloatingDockItemId;
  onSelectDockItem: (id: FloatingDockItemId) => void;
  dueReminderCount?: number;
}

export const FloatingNavDock: React.FC<FloatingNavDockProps> = ({
  activeDockId,
  onSelectDockItem,
  dueReminderCount = 0,
}) => {
  const [primaryOrder, setPrimaryOrder] = useState<PrimaryDockItemId[]>(() =>
    loadPrimaryDockOrder()
  );
  const [secondaryOrder, setSecondaryOrder] = useState<SecondaryDockItemId[]>(() =>
    loadSecondaryDockOrder()
  );
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null);
  const [hoveredDockId, setHoveredDockId] = useState<FloatingDockItemId | null>(null);

  const handleDragStart = useCallback(
    (e: React.DragEvent<HTMLButtonElement>, group: DockPillGroup, id: FloatingDockItemId) => {
      setDragState({ group, id });
      setDropTarget(null);
      e.dataTransfer.effectAllowed = 'move';
      try {
        e.dataTransfer.setData('text/plain', `${group}:${id}`);
      } catch {
        // ignore dataTransfer restrictions
      }
    },
    []
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>, group: DockPillGroup, targetId: FloatingDockItemId) => {
      if (!dragState || dragState.group !== group) {
        return;
      }
      e.preventDefault();
      if (dragState.id === targetId) {
        if (dropTarget) setDropTarget(null);
        return;
      }
      e.dataTransfer.dropEffect = 'move';
      const rect = e.currentTarget.getBoundingClientRect();
      const position: 'before' | 'after' =
        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

      setDropTarget((prev) =>
        prev && prev.group === group && prev.id === targetId && prev.position === position
          ? prev
          : { group, id: targetId, position }
      );
    },
    [dragState, dropTarget]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>, group: DockPillGroup, targetId: FloatingDockItemId) => {
      e.preventDefault();
      let sourceGroup = dragState?.group ?? null;
      let sourceId: string | null = dragState?.id ?? null;

      if (!sourceId || !sourceGroup) {
        try {
          const payload = e.dataTransfer.getData('text/plain');
          const [parsedGroup, parsedId] = payload.split(':');
          if ((parsedGroup === 'primary' || parsedGroup === 'secondary') && parsedId) {
            sourceGroup = parsedGroup;
            sourceId = parsedId;
          }
        } catch {
          // ignore dataTransfer read restrictions
        }
      }

      if (sourceGroup === group && sourceId && sourceId !== targetId) {
        const position =
          dropTarget?.group === group && dropTarget.id === targetId
            ? dropTarget.position
            : 'before';

        if (group === 'primary' && isPrimaryDockItemId(sourceId) && isPrimaryDockItemId(targetId)) {
          setPrimaryOrder((prev) => {
            const next = reorderPrimaryDockIds(prev, sourceId, targetId, position);
            savePrimaryDockOrder(next);
            return next;
          });
        } else if (
          group === 'secondary' &&
          isSecondaryDockItemId(sourceId) &&
          isSecondaryDockItemId(targetId)
        ) {
          setSecondaryOrder((prev) => {
            const next = reorderSecondaryDockIds(prev, sourceId, targetId, position);
            saveSecondaryDockOrder(next);
            return next;
          });
        }
      }

      setDragState(null);
      setDropTarget(null);
    },
    [dragState, dropTarget]
  );

  const handleDragEnd = useCallback(() => {
    setDragState(null);
    setDropTarget(null);
  }, []);

  const isDraggingAny = dragState !== null;

  const renderDockButton = (id: FloatingDockItemId, group: DockPillGroup) => {
    const item = DOCK_ITEM_META[id];
    if (!item) return null;
    const Icon = item.icon;
    const isActive = activeDockId === id;
    const isDraggingThis = dragState?.group === group && dragState.id === id;
    const showBeforeLine =
      isDraggingAny &&
      dropTarget?.group === group &&
      dropTarget.id === id &&
      dropTarget.position === 'before';
    const showAfterLine =
      isDraggingAny &&
      dropTarget?.group === group &&
      dropTarget.id === id &&
      dropTarget.position === 'after';

    return (
      <div
        key={id}
        onDragOver={(e) => handleDragOver(e, group, id)}
        onDrop={(e) => handleDrop(e, group, id)}
        className="relative group flex items-center justify-center"
      >
        {/* Tungsten Amber Drag Insertion Indicator (Before) */}
        {showBeforeLine && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1 left-1 right-1 h-0.5 rounded-full bg-[#F59E0B] shadow-[0_0_8px_rgba(245,158,11,0.85)]"
          />
        )}

        <button
          type="button"
          draggable
          data-testid={`floating-dock-${id}`}
          aria-label={item.label}
          aria-current={isActive ? 'page' : undefined}
          onMouseEnter={() => setHoveredDockId(id)}
          onMouseLeave={() => setHoveredDockId((cur) => (cur === id ? null : cur))}
          onClick={(e) => {
            setHoveredDockId(null);
            e.currentTarget.blur();
            onSelectDockItem(id);
          }}
          onDragStart={(e) => {
            setHoveredDockId(null);
            handleDragStart(e, group, id);
          }}
          onDragEnd={handleDragEnd}
          className={`relative w-9 h-9 rounded-xl flex items-center justify-center border cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70 ${
            isDraggingThis
              ? 'opacity-40 border-[#F59E0B]/50'
              : isDraggingAny
                ? 'border-transparent'
                : ''
          } ${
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

        {/* Right-Side Hover Label Pill — active pointer hover only, immediately dismissed on click/leave */}
        {!isDraggingAny && hoveredDockId === id && (
          <div
            role="tooltip"
            className={`pointer-events-none absolute ${
              group === 'primary'
                ? 'left-[calc(100%+78px)]'
                : 'left-[calc(100%+14px)]'
            } top-1/2 -translate-y-1/2 z-[70] px-2.5 py-1.5 rounded-lg bg-[#0D1015] backdrop-blur-md border border-white/[0.14] text-xs font-medium text-[#F8FAFC] shadow-2xl whitespace-nowrap transition-opacity duration-100`}
          >
            {item.label}
            {id === 'pipeline' && dueReminderCount > 0 && (
              <span className="ml-1.5 font-mono text-[10px] text-[#F59E0B] tabular-nums">
                {dueReminderCount}
              </span>
            )}
          </div>
        )}

        {/* Tungsten Amber Drag Insertion Indicator (After) */}
        {showAfterLine && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-1 left-1 right-1 h-0.5 rounded-full bg-[#F59E0B] shadow-[0_0_8px_rgba(245,158,11,0.85)]"
          />
        )}
      </div>
    );
  };

  return (
    <nav
      aria-label="Workspace floating dock"
      data-testid="workspace-floating-dock"
      className={`hidden md:flex fixed left-4 top-1/2 -translate-y-1/2 ${LAYER_CLASS.APP_CHROME} items-center gap-2.5 pointer-events-none select-none`}
    >
      {/* Pill 1: Primary Left Floating Glass Dock (11 core workspace destinations) */}
      <div
        data-testid="workspace-floating-dock-primary"
        className="youtumax-float-pill pointer-events-auto relative z-20 flex flex-col items-center gap-1 py-2 px-1.5 max-h-[calc(100vh-40px)] rounded-2xl bg-[#111419]/75 backdrop-blur-xl border border-white/[0.10] shadow-[0_14px_38px_rgba(0,0,0,0.5)]"
        style={{
          animationDelay: '0s',
          animationPlayState: isDraggingAny ? 'paused' : undefined,
        }}
      >
        {primaryOrder.map((id) => renderDockButton(id, 'primary'))}
      </div>

      {/* Pill 2: Secondary Quick Utility Floating Glass Pill (Notes + Timeline & Calendar + Storyboard) */}
      <div
        data-testid="workspace-floating-dock-secondary"
        className="youtumax-float-pill pointer-events-auto relative z-10 flex flex-col items-center gap-1.5 py-2 px-1.5 rounded-2xl bg-[#111419]/75 backdrop-blur-xl border border-white/[0.10] shadow-[0_14px_38px_rgba(0,0,0,0.5)]"
        style={{
          animationDelay: '1.4s',
          animationPlayState: isDraggingAny ? 'paused' : undefined,
        }}
      >
        {secondaryOrder.map((id) => renderDockButton(id, 'secondary'))}
      </div>
    </nav>
  );
};
