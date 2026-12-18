import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  AudioWaveform,
  Bookmark,
  Calendar,
  Camera,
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
import { MobileSheet } from './MobileSheet';
import {
  WORKSPACE_TOOL_GROUP_LABELS,
  WORKSPACE_TOOL_GROUP_ORDER,
  WORKSPACE_TOOL_REGISTRY,
  type WorkspaceToolIconKey,
  type WorkspaceToolRegistryItem,
} from './workspaceNavigation';
import {
  stripMarkdownForPreview,
  type PersonalHelperBrief,
} from '../../utils/personalHelperBrief';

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

export interface MobileCommandHubProps {
  open: boolean;
  onClose: () => void;
  activeSurfaceKey: string;
  onSelectTool: (item: WorkspaceToolRegistryItem) => void;
  advancedMode?: boolean;
  onToggleAdvancedMode?: (next: boolean) => void;
  helperBrief?: PersonalHelperBrief | null;
  onOpenDailyBrief?: () => void;
  onAskHelper?: () => void;
  onQuickNote: () => void;
  onQuickPhotoNote?: () => void;
  onQuickIgStories?: () => void;
  onQuickGuidedScript?: () => void;
}

/**
 * Full-parity Mobile OS Command Hub (replaces desktop FloatingNavDock on iPhone).
 * Driven 100% by the single-source `WORKSPACE_TOOL_REGISTRY` with Core Loop vs
 * Advanced Studios gating so new creators stay focused without losing power tools.
 */
export const MobileCommandHub: React.FC<MobileCommandHubProps> = ({
  open,
  onClose,
  activeSurfaceKey,
  onSelectTool,
  advancedMode = false,
  onToggleAdvancedMode,
  helperBrief,
  onOpenDailyBrief,
  onAskHelper,
  onQuickNote,
  onQuickPhotoNote,
  onQuickIgStories,
  onQuickGuidedScript,
}) => {
  const [query, setQuery] = useState('');

  const groupedTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    const basePool = q
      ? WORKSPACE_TOOL_REGISTRY
      : advancedMode
        ? WORKSPACE_TOOL_REGISTRY
        : WORKSPACE_TOOL_REGISTRY.filter((item) => !item.advancedOnly);

    const filtered = q
      ? basePool.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            item.description.toLowerCase().includes(q) ||
            item.keywords.some((k) => k.toLowerCase().includes(q))
        )
      : basePool;

    return WORKSPACE_TOOL_GROUP_ORDER.map((group) => ({
      group,
      label: WORKSPACE_TOOL_GROUP_LABELS[group],
      items: filtered.filter((item) => item.group === group),
    })).filter((bucket) => bucket.items.length > 0);
  }, [query, advancedMode]);

  const handleClose = () => {
    setQuery('');
    onClose();
  };

  return (
    <MobileSheet
      open={open}
      onClose={handleClose}
      overlayId="mobile-command-hub"
      testId="mobile-command-hub"
      title="Command Hub"
      subtitle="All YouTuMax workspaces & tools"
      heightMode="tall"
    >
      <div className="space-y-4">
        {/* 1. Compact Personal AI Helper Daily Brief Card */}
        {helperBrief && (
          <div
            data-testid="hub-helper-brief-card"
            className="rounded-2xl bg-gradient-to-br from-[#161B22] to-[#11151B] border border-[#E89D3C]/30 p-3.5 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#E89D3C] shrink-0" />
                  <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                    {helperBrief.helperName} · Daily Brief
                  </span>
                  {helperBrief.badgeCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#E89D3C]/15 border border-[#E89D3C]/35 font-mono text-[10px] font-semibold text-[#FBBF24]">
                      {helperBrief.badgeCount}
                    </span>
                  )}
                </div>
                <p className="text-[12px] text-[#CBD5E1] line-clamp-2 mt-1">
                  {stripMarkdownForPreview(helperBrief.headlineCue)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onOpenDailyBrief && (
                <button
                  type="button"
                  data-testid="hub-open-daily-brief-btn"
                  onClick={() => {
                    handleClose();
                    onOpenDailyBrief();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-[#F8FAFC] cursor-pointer transition-colors"
                >
                  <span>Open Daily Brief</span>
                </button>
              )}
              {onAskHelper && (
                <button
                  type="button"
                  data-testid="hub-ask-helper-btn"
                  onClick={() => {
                    handleClose();
                    onAskHelper();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-[#E89D3C] hover:bg-[#F5B153] text-xs font-semibold text-[#0B0E11] cursor-pointer transition-colors shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Ask {helperBrief.helperName}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Featured Standalone Video Editor Card */}
        {(() => {
          const videoEditorTool = WORKSPACE_TOOL_REGISTRY.find((t) => t.id === 'video-editor');
          if (!videoEditorTool) return null;
          const isEditorActive = activeSurfaceKey === 'video-editor';
          return (
            <button
              type="button"
              data-testid="hub-featured-video-editor-card"
              onClick={() => {
                handleClose();
                onSelectTool(videoEditorTool);
              }}
              className={`w-full flex items-center gap-3.5 min-h-[60px] p-3.5 rounded-2xl border text-left cursor-pointer transition-colors ${
                isEditorActive
                  ? 'bg-[#E89D3C]/14 border-[#E89D3C]/65'
                  : 'bg-gradient-to-r from-[#161B22] via-[#131820] to-[#17130D] border-[#E89D3C]/30 hover:border-[#E89D3C]/60'
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-[#E89D3C]/15 border border-[#E89D3C]/40 flex items-center justify-center text-[#E89D3C] shrink-0">
                <Scissors className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-[#F8FAFC]">
                    Video Editor
                  </span>
                  <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[#E89D3C]">
                    Rough Cut Studio
                  </span>
                </div>
                <p className="text-[11.5px] text-[#94A3B8] truncate mt-0.5">
                  Cut dead air, DNA captions, -14 LUFS &amp; GPU MP4
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#E89D3C] shrink-0" />
            </button>
          );
        })()}

        {/* 2. Quick Create 1-Tap Row */}
        <div className="space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#8D99A6] px-0.5">
            Quick Create
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="hub-quick-note-btn"
              onClick={() => {
                handleClose();
                onQuickNote();
              }}
              className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-[#161B22] border border-white/[0.08] hover:border-[#E89D3C]/40 text-xs font-medium text-[#F3F5F7] cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4 text-[#E89D3C] shrink-0" />
              <span className="truncate">Quick Note</span>
            </button>

            {onQuickPhotoNote && (
              <button
                type="button"
                data-testid="hub-quick-photo-note-btn"
                onClick={() => {
                  handleClose();
                  onQuickPhotoNote();
                }}
                className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-[#161B22] border border-white/[0.08] hover:border-[#E89D3C]/40 text-xs font-medium text-[#F3F5F7] cursor-pointer transition-colors"
              >
                <Camera className="w-4 h-4 text-[#E89D3C] shrink-0" />
                <span className="truncate">Photo Note</span>
              </button>
            )}

            {onQuickIgStories && (
              <button
                type="button"
                data-testid="hub-quick-ig-stories-btn"
                onClick={() => {
                  handleClose();
                  onQuickIgStories();
                }}
                className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-[#161B22] border border-white/[0.08] hover:border-[#E89D3C]/40 text-xs font-medium text-[#F3F5F7] cursor-pointer transition-colors"
              >
                <Sparkles className="w-4 h-4 text-[#E89D3C] shrink-0" />
                <span className="truncate">IG Stories</span>
              </button>
            )}

            {onQuickGuidedScript && (
              <button
                type="button"
                data-testid="hub-quick-guided-script-btn"
                onClick={() => {
                  handleClose();
                  onQuickGuidedScript();
                }}
                className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-[#161B22] border border-white/[0.08] hover:border-[#E89D3C]/40 text-xs font-medium text-[#F3F5F7] cursor-pointer transition-colors"
              >
                <FileText className="w-4 h-4 text-[#E89D3C] shrink-0" />
                <span className="truncate">Guided Script</span>
              </button>
            )}
          </div>
        </div>

        {/* 3. Advanced Studios Mode Switch */}
        {onToggleAdvancedMode && (
          <button
            type="button"
            role="switch"
            aria-checked={advancedMode}
            data-testid="hub-advanced-mode-toggle"
            onClick={() => onToggleAdvancedMode(!advancedMode)}
            className="w-full flex items-center justify-between gap-3 min-h-[52px] px-3.5 py-2.5 rounded-xl bg-[#13181E] border border-white/[0.08] text-left cursor-pointer transition-colors hover:border-[#E89D3C]/40"
          >
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[#F3F5F7]">
                Advanced Studios
              </div>
              <p className="text-[11.5px] text-[#8D99A6] truncate">
                {advancedMode
                  ? 'Showing all 21 studios including Board, Carousels & DM Inbox'
                  : 'Focused Discover-to-Shoot loop · tap to show 11 extra studios'}
              </p>
            </div>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                advancedMode ? 'bg-[#E89D3C]' : 'bg-[#222B35]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-[#0B0E11] transition-transform ${
                  advancedMode ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </span>
          </button>
        )}

        {/* 4. Non-Autofocused Search Filter (>= 16px to prevent iOS Safari zoom) */}
        <div className="relative">
          <Search
            className="w-4 h-4 text-[#8D99A6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="hub-search-input"
            aria-label="Filter workspaces and tools"
            placeholder="Find any tool, view, or workflow…"
            className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-[#0B0E11] border border-white/[0.1] text-base text-[#F3F5F7] placeholder:text-[#64748B] focus:outline-none focus:border-[#E89D3C]/60"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear filter"
              className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-lg text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 5. Categorized Tools Registry */}
        {groupedTools.length === 0 ? (
          <div className="rounded-2xl bg-[#0B0E11]/70 border border-white/[0.06] px-4 py-6 text-center text-xs text-[#8D99A6]">
            No tools match &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <div className="space-y-4">
            {groupedTools.map((bucket) => (
              <section
                key={bucket.group}
                aria-label={`${bucket.label} tools`}
                className="space-y-1.5"
              >
                <div className="text-[11px] font-semibold text-[#8D99A6] px-0.5">
                  {bucket.label}
                </div>
                <div className="space-y-1.5">
                  {bucket.items.map((item) => {
                    const Icon = TOOL_ICON_MAP[item.icon] || LayoutGrid;
                    const isActive =
                      !item.actionType && item.surfaceKey === activeSurfaceKey;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`hub-tool-${item.id}`}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => {
                          if (item.advancedOnly && !advancedMode && onToggleAdvancedMode) {
                            onToggleAdvancedMode(true);
                          }
                          handleClose();
                          onSelectTool(item);
                        }}
                        className={`w-full flex items-center gap-3 min-h-[52px] px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#E89D3C]/14 border-[#E89D3C]/45 text-[#F8FAFC]'
                            : 'bg-[#161B22]/85 border-white/[0.07] hover:border-white/[0.16] text-[#F3F5F7]'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-[#E89D3C] text-[#0B0E11]'
                              : 'bg-[#0B0E11] border border-white/[0.08] text-[#E89D3C]'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[13.5px] font-semibold tracking-tight truncate">
                              {item.label}
                            </span>
                            {isActive && (
                              <span className="text-[11px] font-medium text-[#E89D3C] shrink-0">
                                · Active
                              </span>
                            )}
                            {!isActive && item.advancedOnly && !advancedMode && (
                              <span className="text-[11px] text-[#8D99A6] shrink-0">
                                · Advanced
                              </span>
                            )}
                          </div>
                          <p className="text-[11.5px] text-[#94A3B8] truncate mt-0.5">
                            {item.description}
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[#64748B] shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </MobileSheet>
  );
};
